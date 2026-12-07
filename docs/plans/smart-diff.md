# Smart Diff - Development Plan

## Overview
The PR **Files changed** tab gets two features (L03 homework, source of truth: `docs/lab3/hw3-smart-diff.md`):
1. Files are grouped by role in a fixed order **core -> tests -> wiring -> docs -> boilerplate**. A pure,
   rule-ordered classifier `classifyFile(path)` decides each file's role. A new no-LLM route `GET /pulls/:id/smart-diff`
   serves the groups.
2. The findings from the latest reviews appear inside the diff. Each group header shows how many files have findings,
   each file card shows a dot, each finding line gets a coloured bar and a severity label, and the finding card
   (severity, title, rationale, Accept/Dismiss) renders under the line.
   An "Original order" toggle switches back to GitHub order. The Agent runs tab does not change.

This plan does not cover the demo test PR, the video or the PR description. The main session handles them.

### Verified building blocks (HEAD of `lab/l03-subagents`)
| Item | Locator | Note |
|---|---|---|
| `SmartDiffRole` = 3 values | `server/src/vendor/shared/contracts/brief.ts:81`, `client/src/vendor/shared/contracts/brief.ts:81` | Extended to 5 values in T1 |
| `SmartDiffFile` / `SmartDiffGroup` / `SmartDiff` | `server/src/vendor/shared/contracts/brief.ts:84-113` | `finding_lines: number[]`, `split_suggestion{too_big,total_lines,proposed_splits}` |
| `SmartDiffResponse = SmartDiff` | `server/src/vendor/shared/contracts/review-api.ts:64-65` | Route response schema |
| Sync guard | `server/test/vendor-shared-sync.test.ts:45-48` | `brief.ts` is not in `ALLOWED_DRIFT` (`:16-25`), so both copies must be byte-identical |
| `PrFile` | `server/src/vendor/shared/contracts/platform.ts:178-183` | path, additions, deletions, patch |
| `Finding` / `Severity` | `server/src/vendor/shared/contracts/findings.ts:11,47-62` | Severity = CRITICAL, WARNING, SUGGESTION; anchor on `start_line` |
| `FindingRecord` / `ReviewRecord` | `server/src/vendor/shared/contracts/review-api.ts:15-38` | `ReviewRecord.kind`, `agent_id`, `created_at`, `findings[]` |
| `ReviewRepository.getPull/getPrFiles/reviewsForPull` | `server/src/modules/reviews/repository.ts:31,39,64` | `reviewsForPull` returns newest first (`repository/review.repo.ts:58-74`). `getPull` is workspace-scoped |
| `container.reviewRepo` | `server/src/platform/container.ts:118-119` | Shared repository getter |
| Service pattern with an injectable repository | `server/src/modules/intent/service.ts:22-30` | `constructor(container, repo?)` |
| Route pattern with a contract response schema | `server/src/modules/intent/routes.ts:3,17-24` | Subpath import `@devdigest/shared/contracts/review-api.js` |
| Module registry | `server/src/modules/index.ts:12,27-39` | |
| `GET /pulls/:id` reads files from `pr_files` the same way | `server/src/modules/pulls/routes.ts:246` | The smart-diff file set matches the PR detail |
| `DiffTab` | `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx:18-65` | Comments toggle state `showComments` at `:22`, starts hidden |
| `DiffTab` mount | `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:164-171` | Receives `prId`, `files=pr.files` |
| `DiffViewer` | `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx:14-32` | Flat `files.map(FileCard)` |
| `FileCard` | `client/src/components/diff-viewer/FileCard/FileCard.tsx:33-96` | Auto-expand `:35-37`. `parsePatch` `:38`. Thread partition `:43-49`. Comment counter `:67-74` |
| `AUTO_EXPAND_MAX_LINES = 200` | `client/src/components/diff-viewer/constants.ts:4` | |
| `parsePatch` (oldNo/newNo) | `client/src/components/diff-viewer/helpers.ts:12-38` | |
| `keysForLine` / `partitionThreads` | `client/src/components/diff-viewer/comments.ts:63-74,89-106` | `RIGHT:<newNo>` for add and ctx lines |
| `CodeLine` | `client/src/components/diff-viewer/CodeLine/CodeLine.tsx:12-84` | Threads rendered under the row at `:67-71` |
| `FindingCard` | `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx:26-117` | Severity, title, rationale, Accept/Dismiss through `onAction`. Collapsible (`defaultExpanded`) |
| `SEV` / `SeverityBadge` | `client/src/vendor/ui/primitives/tokens.ts:6-14`, `client/src/vendor/ui/primitives/Badge.tsx:52` | `SEV[sev].c` gives the colour |
| `usePrReviews` / `useFindingAction` | `client/src/lib/hooks/reviews.ts:52-58,140-162` | Keys `["reviews", prId]`. The action invalidates them when `prId` is passed (`:159`) |
| `usePrActiveRuns` | `client/src/lib/hooks/reviews.ts:29-36` | Polls while runs are active |
| Global `staleTime` 30 s | `client/src/lib/providers.tsx:28` | |
| `smartDiff` i18n keys | `client/messages/en/prReview.json:55-64` | coreLabel, wiringLabel, boilerplateLabel, filesCount, findingLines, groupedByRole, ... |
| Shared component using the `prReview` namespace (precedent) | `client/src/components/run-cost-badge/RunCostBadge.tsx` | |

## Requirements
Each requirement is tagged with its HW priority.
- **R1 (P2)** The `SmartDiffRole` enum is `['core','tests','wiring','docs','boilerplate']` in BOTH `brief.ts` copies, and the copies are identical.
- **R2 (P2)** A pure `classifyFile(path): SmartDiffRole` with no Fastify, Drizzle, Container or I/O imports.
  - Rules are checked in this order, first match wins: boilerplate -> tests -> wiring -> docs -> core.
  - The patterns, the check order and the display order live in ONE constants file.
  - Backslashes in paths are normalised to `/`.
- **R3 (P2)** A table test "path -> role" covers every pattern family and the 3 required edge cases:
  - `__tests__/__snapshots__/x.snap` -> boilerplate
  - `.claude/skills/security/SKILL.md` -> wiring
  - `e2e/README.md` -> tests
- **R4 (P1, P2)** `GET /pulls/:id/smart-diff` returns `SmartDiffResponse`:
  - It is validated by the Fastify response schema.
  - It always has 5 groups in display order. Files inside a group keep the `pr_files` order.
  - `finding_lines` holds the sorted, unique `start_line`s of the selected findings for that file.
  - `split_suggestion = { too_big: false, total_lines: sum(additions+deletions), proposed_splits: [] }`.
  - An unknown PR returns 404.
  - A non-uuid id returns 422.
- **R5 (P2)** The smart-diff route never calls the LLM (`container.llm` is never touched). Grouping works when the PR has no reviews: every `finding_lines` is `[]`.
- **R6** Findings selection, the same rule on the server and the client: reviews with `kind === 'review'`, the newest review per `agent_id`, all of its findings. This is decision D1.
- **R7 (P1)** Grouped view: 5 group headers in order, each with an i18n role label and an i18n file count. Files in `docs` and `boilerplate` start collapsed. Other files follow `AUTO_EXPAND_MAX_LINES`.
- **R8 (P1)** The group header shows a dot and N before the file count, where N is the number of FILES in the group with `finding_lines.length > 0`. It is hidden when N = 0.
- **R9 (P1)** A file card with findings shows a severity-coloured dot next to the path, with no number.
- **R10 (P1, P2)** In an expanded file, each finding anchored to `RIGHT:${start_line}`:
  - The line gets a 3px coloured left bar and a right-aligned label: CRITICAL -> "blocker", WARNING -> "warning", SUGGESTION -> "suggestion".
  - The `FindingCard` (severity, title, rationale) renders under that line.
- **R11 (P2)** Accept and Dismiss in the in-diff card call `useFindingAction` with `prId`. The card then shows the accepted or dismissed state with no reload.
- **R12 (P2)** A finding whose line is not rendered in the patch appears in a "Findings outside the diff" block at the end of that file's body.
- **R13 (P2)** The existing comments toggle also hides and shows the in-diff finding cards. It appears when there are GitHub comments or findings. It starts ON (decision D3). Bars, labels and dots always stay visible.
- **R14 (P1)** An "Original order" toggle shows the flat GitHub-order list, with findings still inline. Toggling back restores the groups.
- **R15 (P3)** The group header is sticky.
- **R16 (P3)** When the PR has no reviews, the view shows one "Review not run yet" hint instead of zero counters.
- **R17 (P3)** Counters refresh without a reload. The smart-diff query key is nested under `["reviews", prId]`, so existing invalidations refresh it. `DiffTab` invalidates `["reviews", prId]` when active runs drop to 0.
- **R18 (P3)** Every new UI string comes from `prReview.json` `smartDiff`, including `testsLabel` and `docsLabel`.

## Affected modules & contracts
- **server**
  - Shared contract edit, both copies: `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`.
  - New module `server/src/modules/smart-diff/` with `constants.ts`, `classifier.ts`, `helpers.ts`, `service.ts`, `routes.ts`, registered in `server/src/modules/index.ts`.
  - Reuses `ReviewRepository` (no new repository, no schema change, no migration).
- **client**
  - `client/messages/en/prReview.json`
  - `client/src/lib/hooks/smart-diff.ts` (new) and `hooks/index.ts`
  - `client/src/components/diff-viewer/*`: findings support
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/*`: grouping, toggles, findings wiring
- Not touched: `reviewer-core`, `e2e`, DB schema and migrations, `vendor/ui`.

## Architecture
- **Server**
  - `routes.ts` (delivery) calls `getContext` and then one call, `SmartDiffService.get`.
  - The service (application) reads `getPull` -> `getPrFiles` + `reviewsForPull` through `ReviewRepository`. It then runs the pure helpers `selectLatestReviews` -> `buildSmartDiff`, which call `classifyFile` from `constants.ts`.
  - There is no port call, so the route is LLM-free by construction.
- **Client**
  - `FindingCard` lives in a route-private folder, so the shared `diff-viewer` must not import it. `diff-viewer` gets a `DiffFindingApi` instead, the same idea as `DiffCommentApi`: `{ findings, show, renderFinding }`. `DiffTab` supplies `renderFinding = f => <FindingCard .../>`.
  - Group membership and counters come from the server `SmartDiff`. Finding bodies come from `usePrReviews`.

```mermaid
flowchart LR
  subgraph server
    R[routes.ts GET /pulls/:id/smart-diff] --> S[SmartDiffService.get]
    S --> Repo[(ReviewRepository: getPull, getPrFiles, reviewsForPull)]
    S --> H[helpers: selectLatestReviews, buildSmartDiff]
    H --> C[classifier.classifyFile + constants]
  end
  subgraph client
    DT[DiffTab] --> HS[useSmartDiff key reviews,prId,smart-diff]
    DT --> HR[usePrReviews / useFindingAction]
    DT --> G[SmartDiffGroup x5] --> DV[DiffViewer + DiffFindingApi]
    DV --> FC[FileCard: dot, partitionFindings] --> CL[CodeLine: bar + label + renderFinding]
  end
  HS -->|HTTP| R
```

## Tasks

### T1 Extend SmartDiffRole to 5 values (both contract copies)
- Action: In both `brief.ts` copies, change line 81 to `z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate'])`. Change nothing else, and keep the two files byte-identical.
- Package / Type: server + client / backend
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`
- Depends-on: -
- Acceptance:
  - The sync test passes: `cd server && pnpm exec vitest run test/vendor-shared-sync.test.ts`.
  - Both packages typecheck: `cd server && pnpm typecheck`, `cd client && pnpm typecheck`.
- Gotchas:
  - Shared contract rule: `AGENTS.md` (Conventions), `server/AGENTS.md` (Conventions).
  - Today nothing else references `SmartDiffRole` (grep of `server/src` and `client/src`), so nothing else breaks.

### T2 Classifier constants and `classifyFile`
- Action:
  - Create `constants.ts`. It exports:
    - `SMART_DIFF_ROLE_ORDER` (display order: core, tests, wiring, docs, boilerplate).
    - `CLASSIFY_RULES: readonly { role: SmartDiffRole; patterns: readonly RegExp[] }[]` in check order boilerplate -> tests -> wiring -> docs. `core` is the fallback.
    - Each RegExp carries a comment with the glob from the HW (`docs/lab3/hw3-smart-diff.md:14-20`). Root-anchored globs: `dist/**`, `build/**`, `e2e/**`, `docs/**`, `.github/**`, `.claude/**`. The `**/` and basename globs match at any depth.
  - Create `classifier.ts` with `export function classifyFile(path: string): SmartDiffRole`. It normalises `\` to `/`, strips a leading `./`, and returns the first matching role, else `'core'`.
  - Only these imports are allowed: `constants.ts` and the `SmartDiffRole` type. No new npm dependency (no glob library, no lockfile change).
- Package / Type: server / core
- Skills: typescript-expert, onion-architecture
- Owned paths: `server/src/modules/smart-diff/constants.ts` (new), `server/src/modules/smart-diff/classifier.ts` (new)
- Depends-on: T1
- Acceptance:
  - `cd server && pnpm typecheck` passes.
  - Pure-module check: `grep -nE "fastify|drizzle|container|node:" server/src/modules/smart-diff/classifier.ts server/src/modules/smart-diff/constants.ts` returns nothing.
  - The behaviour itself is checked by T5.
- Gotchas:
  - The file is reused in L08 as a prompt filter, so keep it free of HTTP and DB.
  - Barrel `index.ts|index.js` is a basename match at any depth.
  - `*.config.*` matches `vite.config.ts` and `next.config.mjs`.

### T3 Pure helpers: select reviews, build SmartDiff
- Action: Create `helpers.ts` with two exported functions.
  - `selectLatestReviews(rows: { review: ReviewRow; findings: FindingRow[] }[])`: keep rows with `review.kind === 'review'`, then keep the newest by `createdAt` per `agentId`. A `null` agent is one bucket. Returns the kept rows.
  - `buildSmartDiff(files: { path; additions; deletions }[], findings: { file; startLine }[]): SmartDiff`:
    - Always returns 5 groups in `SMART_DIFF_ROLE_ORDER`.
    - Files keep the input order within a group.
    - `pseudocode_summary: null`.
    - `finding_lines` = sorted unique `startLine` for `finding.file === file.path`.
    - Findings for paths that are not in `files` are ignored.
    - `split_suggestion = { too_big: false, total_lines: Σ(additions+deletions), proposed_splits: [] }`.
- Package / Type: server / core
- Skills: typescript-expert, onion-architecture
- Owned paths: `server/src/modules/smart-diff/helpers.ts` (new)
- Depends-on: T2
- Acceptance:
  - `cd server && pnpm typecheck` passes.
  - Behaviour is checked in T6 (`server/test/smart-diff-helpers.test.ts`).
- Gotchas: Row types come from `server/src/modules/reviews/repository.ts:18-20` (`FindingRow`, `ReviewRow`). Use import type only.

### T4 SmartDiffService, route, registration
- Action:
  - `service.ts`: `class SmartDiffService { constructor(private container: Container, repo?: ReviewRepository) }`, with the repository defaulting to `container.reviewRepo` (pattern: `server/src/modules/intent/service.ts:25-30`).
  - `get(workspaceId, prId)` does the following:
    1. `getPull` (workspace-scoped); throw `NotFoundError('Pull request not found')` if it is missing.
    2. Call `getPrFiles(pull.id)` and `reviewsForPull(pull.id)` in parallel.
    3. Return `buildSmartDiff(files, selectLatestReviews(rows).flatMap(r => r.findings))`.
    4. It makes no `container.llm()`, `github()` or `git` call.
  - `routes.ts`: `GET /pulls/:id/smart-diff` with `{ schema: { params: IdParams, response: { 200: SmartDiffResponse } } }`. Import from `@devdigest/shared/contracts/review-api.js`. The handler is only `getContext` + `service.get`.
  - Register `smartDiff` in `server/src/modules/index.ts` (static import + entry).
- Package / Type: server / backend
- Skills: fastify-best-practices, onion-architecture, zod
- Owned paths: `server/src/modules/smart-diff/service.ts` (new), `server/src/modules/smart-diff/routes.ts` (new), `server/src/modules/index.ts`
- Depends-on: T3
- Acceptance:
  - `cd server && pnpm typecheck` passes.
  - `grep -rnE "llm|github\(|\.git\b" server/src/modules/smart-diff/` returns nothing.
  - Behaviour is checked in T6.
- Gotchas:
  - Do not copy the legacy `container.db`-in-route pattern from `server/src/modules/pulls/routes.ts` (onion-architecture skill, "Known legacy violations").
  - PRs synced by poll have no `pr_files` until `GET /pulls/:id` runs (`server/INSIGHTS.md`, What Doesn't Work, 2026-12-02). The tab only opens after that GET, so this is acceptable (see Risks).

### T5 Test: classifier table "path -> role"
- Action: Write a table-driven `it.each` test of `classifyFile`. It needs at least one row per pattern family in `docs/lab3/hw3-smart-diff.md:14-20`, which comes to about 30 rows:
  - boilerplate: `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `Cargo.lock`, `dist/a.js`, `build/x`, `a/__snapshots__/b.snap`, `x.snap`, `api.generated.ts`, `vendor.min.js`
  - tests: `a.test.ts`, `a.test.tsx`, `a.it.test.ts`, `a.spec.ts`, `server/test/x.ts`, `pkg/tests/x.py`, `src/__tests__/x.ts`, `e2e/flow.ts`
  - wiring: `src/index.ts`, `lib/index.js`, `vite.config.ts`, `tsconfig.json`, `tsconfig.build.json`, `.eslintrc.cjs`, `.env.example`, `docker-compose.dev.yml`, `.github/workflows/ci.yml`, `.claude/agents/x.md`
  - docs: `notes.md`, `docs/x.png`, `README`, `README.rst`, `CHANGELOG.md`, `LICENSE`
  - core: `server/src/modules/a/service.ts`, `client/src/app/page.tsx`
  - Windows path: `server\\test\\x.ts` -> tests
  - The 3 required edge cases, each with a one-line comment saying which rule order it pins:
    - `__tests__/__snapshots__/x.snap` -> boilerplate
    - `.claude/skills/security/SKILL.md` -> wiring
    - `e2e/README.md` -> tests

  Also assert `SMART_DIFF_ROLE_ORDER` equals `['core','tests','wiring','docs','boilerplate']`, and that every rule role is in `SmartDiffRole.options`.
- Package / Type: server / test
- Skills: typescript-expert
- Owned paths: `server/test/smart-diff-classifier.test.ts` (new)
- Depends-on: T2
- Acceptance:
  - `cd server && pnpm exec vitest run test/smart-diff-classifier.test.ts` passes, with the 3 edge cases present by name.
- Gotchas: Unit test only, no DB, so it must not be named `*.it.test.ts` (`server/AGENTS.md`).

### T6 Test: helpers, service (no LLM), route smoke
- Action:
  - `smart-diff-helpers.test.ts` covers:
    - `selectLatestReviews`: newest per agent; summaries dropped; the null-agent bucket.
    - `buildSmartDiff`: 5 groups in order including empty ones; within-group order kept; `finding_lines` sorted and unique; foreign-path findings ignored; `total_lines` sum; `too_big: false`; the result passes `SmartDiff.parse`.
  - `smart-diff-service.test.ts` uses a mock repository (pattern `server/test/intent-service.test.ts:29-58`) and covers:
    - With no reviews, every group has `finding_lines` `[]` and files are grouped (R5).
    - With 2 agents x 2 reviews, only the latest per agent counts.
    - An unknown PR throws `NotFoundError`.
    - The container `llm` is a `vi.fn()` and is asserted NOT called, and the same for `github` (R5).
  - `smart-diff-routes.test.ts`: `GET /pulls/not-a-uuid/smart-diff` returns 422 `validation_error` (pattern `server/test/intent-routes.test.ts:9-19`), which proves the route is registered.
- Package / Type: server / test
- Skills: typescript-expert
- Owned paths: `server/test/smart-diff-helpers.test.ts` (new), `server/test/smart-diff-service.test.ts` (new), `server/test/smart-diff-routes.test.ts` (new)
- Depends-on: T4
- Acceptance: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` passes. Only the 8 known Windows legacy failures may remain (`server/INSIGHTS.md`, Recurring Errors, 2026-12-02).
- Gotchas: Report a suspected bug to the caller instead of editing product code.

### T7 Client i18n keys and `useSmartDiff` hook
- Action:
  - Add keys to `prReview.json` `smartDiff`; keep the existing keys unchanged:
    - `testsLabel` "Tests", `docsLabel` "Docs"
    - `originalOrder` "Original order", `groupByRole` "Group by role"
    - `filesWithFindings` "{count} files with findings" (aria/title of the header counter)
    - `fileHasFindings` "Has findings" (aria of the dot)
    - `notReviewed` "Review not run yet - run a review to see findings in the diff"
    - `outsideDiffTitle` "Findings outside the diff"
    - `lineLabel` `{ "CRITICAL": "blocker", "WARNING": "warning", "SUGGESTION": "suggestion" }`
    - `showComments` "Show comments ({count})", `hideComments` "Hide comments ({count})"
    - `loadError` "Couldn't group files - showing original order"
  - Create `client/src/lib/hooks/smart-diff.ts`: `useSmartDiff(prId)` = `useQuery({ queryKey: ["reviews", prId, "smart-diff"], queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`), enabled: !!prId, staleTime: 0 })`.
  - Export it from `client/src/lib/hooks/index.ts`.
- Package / Type: client / ui
- Skills: react-best-practices, typescript-expert
- Owned paths: `client/messages/en/prReview.json`, `client/src/lib/hooks/smart-diff.ts` (new), `client/src/lib/hooks/index.ts`
- Depends-on: T1
- Acceptance:
  - `cd client && pnpm typecheck && pnpm test` passes.
  - The JSON parses and the new keys are present: `node -e "const m=require('./client/messages/en/prReview.json').smartDiff;for(const k of ['testsLabel','docsLabel','originalOrder','lineLabel','outsideDiffTitle','notReviewed'])if(!m[k])throw k"`.
- Gotchas:
  - The key prefix `["reviews", prId]` is deliberate. `useFindingAction` (`client/src/lib/hooks/reviews.ts:159`), `useRunReview` (`:134`) and `useDeleteReview` (`:86`) invalidate it by prefix, so the counters refresh (R17).
  - Global `staleTime` is 30 s (`client/src/lib/providers.tsx:28`), so set 0 here.

### T8 diff-viewer pure findings module
- Action:
  - Create `client/src/components/diff-viewer/findings.ts`. It exports:
    - `interface DiffFindingApi { findings: FindingRecord[]; show: boolean; renderFinding: (f: FindingRecord) => ReactNode }` (type-only React import).
    - `findingsForFile(findings, path)`.
    - `findingKey(f)` = `RIGHT:${f.start_line}`.
    - `partitionFindings(fileFindings, renderedKeys): { matched: Map<string, FindingRecord[]>; unanchored: FindingRecord[] }`, mirroring `partitionThreads` (`comments.ts:89-106`).
    - `worstSeverity(findings): Severity | null`.
  - Add `SEVERITY_RANK` (CRITICAL > WARNING > SUGGESTION) to `constants.ts`.
- Package / Type: client / ui
- Skills: typescript-expert, frontend-architecture
- Owned paths: `client/src/components/diff-viewer/findings.ts` (new), `client/src/components/diff-viewer/constants.ts`
- Depends-on: T1
- Acceptance: `cd client && pnpm typecheck` passes. Behaviour is checked in T11.
- Gotchas: Rendered keys come from `keysForLine` (`comments.ts:63-74`). A finding on a deleted-only line has no RIGHT key, so it is unanchored (R12).

### T9 diff-viewer components: dot, line bar and label, inline findings, outside-diff block
- Action:
  - `DiffViewer`:
    - Add optional props `findings?: DiffFindingApi` and `defaultOpen?: boolean`, and forward both to every `FileCard`.
    - Key cards by `f.path`.
  - `FileCard`:
    - Open state is `defaultOpen ?? (additions+deletions <= AUTO_EXPAND_MAX_LINES)`.
    - Compute `fileFindings` and `partitionFindings` with the same rendered keys as the threads (`FileCard.tsx:46-47`).
    - When `fileFindings.length > 0`, render a dot next to the path in `SEV[worst].c`, with `aria-label` = `t("smartDiff.fileHasFindings")` and no number.
    - Pass each line's matched findings to `CodeLine`.
    - When `findings.show`, render the new `UnanchoredFindings` at the end of the body.
  - `CodeLine`:
    - Add an optional `findings?: FindingRecord[]` prop and an optional `renderFinding`.
    - When there are findings on the line, the row gets a 3px left border in the worst severity colour and a right-aligned label `t("smartDiff.lineLabel.<SEV>")`. Both show regardless of `show`.
    - When `show` is on, call `renderFinding(f)` under the row, before the comment threads.
  - New `UnanchoredFindings/` (component + `index.ts`): title `smartDiff.outsideDiffTitle` plus `renderFinding` for each.
  - Add styles to `styles.ts`.
  - Export `DiffFindingApi` from `diff-viewer/index.ts`.
  - Every prop is optional, so the current behaviour and `client/src/test/smoke.test.tsx` stay unchanged.
- Package / Type: client / ui
- Skills: react-best-practices, frontend-architecture, typescript-expert
- Owned paths:
  - `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx`
  - `client/src/components/diff-viewer/FileCard/FileCard.tsx`
  - `client/src/components/diff-viewer/CodeLine/CodeLine.tsx`
  - `client/src/components/diff-viewer/UnanchoredFindings/UnanchoredFindings.tsx` (new)
  - `client/src/components/diff-viewer/UnanchoredFindings/index.ts` (new)
  - `client/src/components/diff-viewer/styles.ts`
  - `client/src/components/diff-viewer/index.ts`
- Depends-on: T7, T8
- Acceptance: `cd client && pnpm typecheck && pnpm test` passes, including the existing `smoke.test.tsx`. Behaviour is checked in T11.
- Gotchas:
  - `diff-viewer` lives in shared `src/components`. It must NOT import the route-private `FindingCard`; the card comes in through `renderFinding` (frontend-architecture, "Where does a file go?").
  - Use `SEV` from `@devdigest/ui` for colours (`client/INSIGHTS.md`, Codebase Patterns 2026-11-22). Do not edit `vendor/ui`.
  - Strings use `useTranslations("prReview")` (precedent `RunCostBadge`).

### T10 DiffTab: grouped view, toggles, findings wiring
- Action:
  - `DiffTab/helpers.ts` (new):
    - `selectLatestFindings(reviews: ReviewRecord[]): FindingRecord[]`, the same rule as the server's `selectLatestReviews` (R6).
    - `buildGroupView(smart: SmartDiff, files: PrFile[]): { role; files: PrFile[]; findingFiles: number; collapsed: boolean }[] | null`. It maps server paths to `PrFile` from `pr.files`. It returns `null` if any `pr.files` path is missing from `smart`, and the caller then falls back to original order. `collapsed = COLLAPSED_ROLES.has(role)`.
  - `DiffTab/constants.ts` (new): `ROLE_LABEL_KEY: Record<SmartDiffRole, string>` (`smartDiff.coreLabel` ... `smartDiff.docsLabel`) and `COLLAPSED_ROLES = new Set(['docs','boilerplate'])`.
  - New `DiffTab/_components/SmartDiffGroup/` with `SmartDiffGroup.tsx`, `index.ts` and `styles.ts`:
    - A sticky header (`position: sticky; top: 0`) showing the role label, then the findings counter (dot + `findingFiles`, only when `reviewed && findingFiles > 0`), then `smartDiff.filesCount`.
    - The body is `<DiffViewer files commenting findings defaultOpen={collapsed ? false : undefined} />`, rendered only when the group has files.
  - `DiffTab.tsx` changes:
    - Call `useSmartDiff(prId)`, `usePrReviews(prId)`, `useFindingAction()`.
    - Add state `order: 'role' | 'original'`, default `'role'`.
    - `showComments` starts `true` (D3).
    - The toggle button appears when `commentCount + findingsCount > 0` and uses the `smartDiff.showComments/hideComments` keys.
    - Add an order toggle button (`smartDiff.originalOrder` / `smartDiff.groupByRole`).
    - Build `findingsApi = { findings: selectLatestFindings(reviews), show: showComments, renderFinding: f => <FindingCard f={f} defaultExpanded onAction={(a) => act.mutate({ findingId: f.id, action: a, prId })} pending={act.isPending} /> }`.
    - Render `smartDiff.notReviewed` when `reviews` is loaded and empty.
    - Grouped view = `SmartDiffGroup` for each group. Original view, smart-diff error, or `buildGroupView === null` = the flat `DiffViewer` (on error, show the `loadError` note).
    - R17: track `usePrActiveRuns(prId)`. When its length goes from >0 to 0, `qc.invalidateQueries({ queryKey: ["reviews", prId] })`.
- Package / Type: client / ui
- Skills: react-best-practices, frontend-architecture, typescript-expert
- Owned paths:
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx`
  - `.../DiffTab/helpers.ts` (new)
  - `.../DiffTab/constants.ts` (new)
  - `.../DiffTab/_components/SmartDiffGroup/SmartDiffGroup.tsx` (new)
  - `.../DiffTab/_components/SmartDiffGroup/index.ts` (new)
  - `.../DiffTab/_components/SmartDiffGroup/styles.ts` (new)
- Depends-on: T7, T9
- Acceptance: `cd client && pnpm typecheck && pnpm test` passes. Behaviour is checked in T12.
- Gotchas:
  - `page.tsx` is NOT changed: it already passes `prId` and `files` (`page.tsx:164-171`).
  - Import `FindingCard` through its folder (`../FindingCard`).
  - `useFindingAction` invalidates only when `prId` is passed (`client/src/lib/hooks/reviews.ts:159`).

### T11 Test: diff-viewer findings
- Action:
  - `findings.test.ts`:
    - `partitionFindings` matched vs unanchored, including a finding on a line outside every hunk and one on a deleted-only line.
    - `worstSeverity` ordering and empty input.
    - `findingsForFile`.
  - `FileCard.test.tsx` (`NextIntlClientProvider` with `prReview` + `shell` messages; pattern `FindingCard.test.tsx:1-6`):
    - The dot shows only when the file has findings, with no number.
    - With `show`, `renderFinding` output appears right after the anchored line.
    - An unanchored finding appears under `outsideDiffTitle`.
    - `show: false` hides the cards but keeps the line label ("blocker").
    - `defaultOpen={false}` starts collapsed even for small files.
  - `CodeLine.test.tsx`: the label text per severity (blocker, warning, suggestion) and the bar style present.
  - Use `fireEvent` only.
- Package / Type: client / test
- Skills: react-testing-library, typescript-expert
- Owned paths:
  - `client/src/components/diff-viewer/findings.test.ts` (new)
  - `client/src/components/diff-viewer/FileCard/FileCard.test.tsx` (new)
  - `client/src/components/diff-viewer/CodeLine/CodeLine.test.tsx` (new)
- Depends-on: T9
- Acceptance: `cd client && pnpm typecheck && pnpm test` passes, with the new files listed in the vitest output.
- Gotchas: `user-event` is not installed (`client/INSIGHTS.md`, Tool & Library Notes 2026-11-22).

### T12 Test: DiffTab grouping, toggles, actions
- Action:
  - `DiffTab/helpers.test.ts`:
    - `selectLatestFindings` uses the same fixture semantics as the T6 server test (latest per agent, summaries dropped).
    - `buildGroupView`: order, `collapsed` flags for docs and boilerplate, `findingFiles` counts files and not findings (2 files with 5 findings gives 2), `null` on a path mismatch.
  - `DiffTab.test.tsx`, with mocked hooks or fetch (pattern `client/src/lib/hooks/conventions.test.tsx:32`):
    - 5 headers in order core, tests, wiring, docs, boilerplate with labels and counts.
    - The lock file sits under Boilerplate and starts collapsed (its patch text is not in the DOM).
    - The header shows the findings counter after reviews exist, and "Review not run yet" when there are none.
    - The "Original order" toggle renders the files in `pr.files` order with no group headers, and toggling back restores them.
    - Clicking Accept in an inline card calls `POST /findings/:id/accept`.
    - Hide comments removes the inline finding cards.
  - `SmartDiffGroup.test.tsx`: the header counter is hidden at 0 and the header has the sticky style.
- Package / Type: client / test
- Skills: react-testing-library, typescript-expert
- Owned paths:
  - `.../DiffTab/helpers.test.ts` (new)
  - `.../DiffTab/DiffTab.test.tsx` (new)
  - `.../DiffTab/_components/SmartDiffGroup/SmartDiffGroup.test.tsx` (new)
- Depends-on: T10
- Acceptance: `cd client && pnpm typecheck && pnpm test` passes.
- Gotchas: Collapsed content is not rendered at all (`FileCard.tsx:76`), so assert with `queryByText(...) === null`.

## Parallel groups
`[T1] -> [T2, T7, T8] -> [T3, T5, T9] -> [T4, T10, T11] -> [T6, T12]`

The owned paths are disjoint in every group:
- T2 touches `server/src/modules/smart-diff/{constants,classifier}`. T7 touches messages + hooks. T8 touches `diff-viewer/{findings,constants}`.
- T3 touches `smart-diff/helpers`. T5 touches `server/test/smart-diff-classifier`. T9 touches the diff-viewer components.
- T4 touches `smart-diff/{service,routes}` + `modules/index.ts`. T10 touches `DiffTab/*` (non-test files). T11 touches the diff-viewer tests.
- T6 touches the server tests. T12 touches the `DiffTab` tests.

## Testing strategy
- **server** (T5, T6): table test for the classifier; tests for the pure helpers; a service test with a mock repository and spies that assert no LLM or GitHub call; a 422 route smoke test. No DB, so no `*.it.test.ts`. Run `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`. `test/vendor-shared-sync.test.ts` guards T1.
- **client** (T11, T12): tests for the pure helpers (`findings.ts`, `DiffTab/helpers.ts`) and RTL component tests (FileCard, CodeLine, SmartDiffGroup, DiffTab) with `NextIntlClientProvider` + `prReview.json`. Run `cd client && pnpm typecheck && pnpm test`.
- Manual check in the browser (main session, for the video): open a PR -> Files changed -> 5 groups -> Run review -> counters, dot and inline card. A vitest pass does not prove `next dev` resolves the imports (`client/INSIGHTS.md`, What Doesn't Work, 2026-12-02); `SmartDiffResponse` is imported as a type only, so the risk is low.

## Risks & mitigations
- **The findings selection rule exists twice (server T3, client T10).** Drift would make the counters disagree with the cards. Mitigation: one rule (R6), the same fixture semantics in T6 and T12. Moving it into `vendor/shared` is out of scope.
- **PRs freshly synced by poll have empty `pr_files`** (`server/INSIGHTS.md`, 2026-12-02). Smart diff would then show 5 empty groups. The Files changed tab renders only after `GET /pulls/:id`, which backfills them, and `buildGroupView` falls back to original order on any path mismatch.
- **Starting `showComments` as ON (D3) changes the current "comments start hidden" behaviour** (`DiffTab.tsx:21-22`). This is needed so that P1 #5 is visible without an extra click.
- **Counters while the user stays on Files changed during a run** rely on the active-runs transition in T10. If that misses, switching tabs remounts the query (`staleTime: 0`).
- Out of scope, noted only: `split_suggestion` heuristics (`too_big` is always false); `pseudocode_summary`; the existing hard-coded strings `"Files changed · N files"` and `"Couldn't post the comment"` in `DiffTab.tsx:37,60`.

## Decisions to confirm
- **D1** "Latest review" means the newest `kind='review'` per agent. One "Run all agents" click then shows all agents' findings, not just the last agent to finish.
- **D2** Every group is always returned and rendered, empty ones as "0 files" headers, so the 5 groups are always visible (P1 #1). Accepted and dismissed findings still count and show their state on the card.
- **D3** The shared comments/findings toggle starts ON.

## Red-flags check
- **DAG ok.** Every `Depends-on` points to an earlier task: T2<-T1, T3<-T2, T4<-T3, T5<-T2, T6<-T4, T7<-T1, T8<-T1, T9<-T7,T8, T10<-T7,T9, T11<-T9, T12<-T10.
- **Owned paths are disjoint** within each parallel group (listed above). T1 owns both `brief.ts` copies in one task.
- **Every requirement is mapped to a task:**

  | Requirement | Tasks |
  |---|---|
  | R1 | T1 |
  | R2 | T2, T5 |
  | R3 | T5 |
  | R4 | T3, T4, T6 |
  | R5 | T4, T6 |
  | R6 | T3, T10, T6, T12 |
  | R7 | T9, T10, T12 |
  | R8 | T10, T12 |
  | R9 | T9, T11 |
  | R10 | T9, T11 |
  | R11 | T10, T12 |
  | R12 | T8, T9, T11 |
  | R13 | T9, T10, T11, T12 |
  | R14 | T10, T12 |
  | R15 | T10, T12 |
  | R16 | T10, T12 |
  | R17 | T7, T10 |
  | R18 | T7 |

- **Do-not-touch is respected.** No migration and no schema change. No lockfile change (the classifier uses RegExp, no glob library). No `.env` or `server/clones/` access. No edits to `vendor/ui`. The only `vendor/shared` edit is T1, applied identically to both copies and guarded by `vendor-shared-sync.test.ts`.
