# Mason cockpit, Part A (external findings) - Implementation Plan
Spec: specs/2026-12-19-mason-cockpit/spec.md (status approved; AC-71 decided by the owner 2026-12-20, see Rulings)

Scope: **Part A only** = G7 / US-9 / US-10 = import of GitHub inline review comments as findings with a source label, plus the PR page by source, plus the four actions on every source. Part B (Mason board, ticket page, inbox, approve/run, flow-engine `--json`, Mason verdict sending, auto-sync, learning from Mason) is **not in this plan**.

## Part B, not in this plan
Part B is split (owner decision 2026-12-20). **B1** (read-only board, ticket page, inbox list, flow-engine `--json`) is planned below, in "# Part B1". What stays for **B2** (not planned yet):
- AC-4 write verbs (`approve`, `run`; B1 builds the runner with the read verbs only), AC-20 (Approve / Reject buttons and the copyable terminal command), AC-21, AC-22 (confirm before an action), AC-23 (approve then `run`), AC-24 (run job + per-key guard), AC-25 (double approve), AC-26 (disabled buttons), AC-27 (action timeout, cancel), AC-28 (audit line), AC-29 (`mason_writes_enabled`, `MASON_WRITES_DISABLED`).
- AC-30 (Mason calls accept/dismiss), AC-32 (finding `id` in the MCP compact verdict; see Recommendations 3), the Mason-side half of AC-63 (Mason looks the finding up and sends the verdict).
- AC-35..AC-39 (auto-sync before the gate, flow-engine side).
Part A only gave Mason the server side of AC-63: the import route and the `source` + `external_id` fields on the reviews read (T6, T8).

## Recommendations
1. Keep **one** GitHub list call per import. The import uses a NEW port method `listAllReviewComments` (paged, max 5 pages = 500 comments, reports `truncated`). The existing `GET /pulls/:id/comments` is left unchanged. It reads only the first 100 comments (server/src/adapters/github/octokit.ts:193-208) and swallows errors (server/src/modules/pulls/routes.ts:309-314), so it cannot be reused for AC-52/AC-53.
2. Do NOT put "import on read" into `GET /pulls/:id` (a GET with side effects, one extra GitHub call per read). The PR page triggers a `POST .../comments/import` once on open from the client (T13, T19).
3. T12 edits `mcp-server/src/format.ts` and `types.ts` (exclude external reviews). Part B's AC-32 (add `id` to compact findings) edits the same file: schedule Part B's MCP task AFTER T12.
4. No new LLM or GitHub-write code path is created. A static test in T6 asserts the module imports no `llm`, `createReviewComment` or `postReview` (AC-56, AC-58).

## Overview
DevDigest gets "external findings": inline review comments from Copilot, Aikido and colleagues are read from GitHub (token chosen per repo owner, read only), stored as findings of one review record per PR and source (no agent, no run, no score), and shown on the PR Findings tab grouped by source with counts, filters, import status and empty states. Every card (any source) has accept, dismiss, create eval case (existing eval-draft flow, owner picked by the user for external findings) and add to skill (text draft, owner edits, saved through the existing skill update as a new skill version, with the finding id and source in the version's change note). Import runs on poll (rate-limited, failure-isolated), on PR page open, on a button, and on request (`POST /pulls/:id/comments/import`).

## Requirements (Part A, copied by id from the spec, no rewording; text is in spec.md)
AC-31, AC-33, AC-34, AC-46, AC-46a, AC-46b, AC-47, AC-48, AC-49, AC-50, AC-51, AC-52, AC-53, AC-54, AC-55, AC-55a, AC-56, AC-57, AC-58, AC-59, AC-60, AC-61, AC-62, AC-63 (server half), AC-64, AC-65, AC-66, AC-67, AC-68, AC-69, AC-70, AC-71, AC-72, AC-73, AC-74, AC-75. Also NF-8 (back-compat), NF-10, NF-11, NF-12. That is **36 ACs**.

## Affected modules & contracts
Shared contracts (BOTH copies, `server/src/vendor/shared/` and `client/src/vendor/shared/`, T1 only):
- NEW `contracts/external-findings.ts`: `ExternalFindingFlags`, `ExternalFindingFields`, `ExternalReviewSource(s)` + `DEFAULT_EXTERNAL_REVIEW_SOURCES`, `ExternalImportResult`, `ExternalImportStatus`, `FindingLinks`, `FindingLinksResponse`, `FindingSkillDraft`, `EvalDraftOwnerQuery`, const `EXTERNAL_SOURCE_DEVDIGEST = 'devdigest'`.
- Additive edits: `contracts/platform.ts` (`PrReviewComment.user_type`, `SettingsKnown.external_review_sources`), `contracts/review-api.ts` (`FindingRecord` + `ReviewRecord` optional fields), `contracts/eval-pipeline.ts` (`EvalCaseSource.finding_source`), `contracts/skills.ts` (`SkillUpdateInput.from_finding`, `SkillVersion.change_note`).
- New fields are optional/nullish so existing client fixtures and callers still typecheck (NF-8). Readers use `source ?? 'devdigest'`.

Server (`server/src/`): `db/schema/reviews.ts`, `db/schema/skills.ts`, NEW `db/schema/external-imports.ts`, `db/schema.ts`, one generated migration; `adapters/github/octokit.ts`, `adapters/mocks.ts`, `vendor/shared/adapters.ts` (server-only port); NEW module `modules/external-findings/`; `modules/polling/routes.ts`; `modules/reviews/{helpers,service,findings,routes}.ts` + 2 new files; `modules/smart-diff/helpers.ts`; `modules/pulls/routes.ts`; `modules/eval/{case-service,routes}.ts`; `modules/skills/*`; `modules/index.ts`.
MCP: `mcp-server/src/{format,types}.ts`. Client: `lib/hooks/*`, `lib/external-findings.ts`, `messages/en/externalFindings.json`, `components/{add-to-skill-button,turn-into-eval-button}`, PR page `_components/{FindingCard,FindingsTab,ReviewRunAccordion,SourceGroups,DiffTab}`, `page.tsx`.

## Architecture
```mermaid
sequenceDiagram
  participant UI as PR page / poll / Mason
  participant R as external-findings routes
  participant S as ExternalFindingsService
  participant C as Container (github(owner))
  participant GH as GitHub (read only)
  participant DB as Postgres
  UI->>R: POST /pulls/:id/comments/import  (or poll calls the service)
  R->>S: import(workspaceId, prId)
  S->>C: github(repo.owner)  (work owner -> GITHUB_TOKEN_WORK only)
  S->>GH: listAllReviewComments (<=500, 1-5 paged reads)
  GH-->>S: comments + truncated  (error -> EXTERNAL_IMPORT_UNAVAILABLE, DB untouched)
  S->>S: pure plan: classify author, map source, diff vs stored
  S->>DB: tx + advisory lock(prId): upsert review(pr,source), upsert findings(review,external_id), flag deleted (only if full fetch), save import state
  S-->>UI: ExternalImportResult
```
Layers: contracts (domain) -> `helpers.ts` pure -> `repository.ts` (Drizzle) -> `service.ts` (ports from Container) -> `routes.ts`. Reads of existing findings keep going through `GET /pulls/:id/reviews`; an external review is a `reviews` row with `agent_id` null, `run_id` null, `kind 'review'`, `verdict/score` null, `source` = label.

Neutral values (spec gap #11, planner decision): severity `SUGGESTION` (lowest of `CRITICAL > WARNING > SUGGESTION`, server/src/vendor/shared/contracts/findings.ts:11), category `external`, confidence `0` (hidden in the UI), kind `finding`.

## Tasks

### T1 Shared contracts (both copies)
- Action: Add `contracts/external-findings.ts` and the additive edits listed above, identical in both copies. `ExternalReviewSource = { login: string; source: string /^[a-z0-9_-]{1,30}$/ }`, array max 20. Default map: `Copilot -> copilot`, `aikido-pr-checks[bot] -> aikido`. `ExternalImportResult = { imported, updated, unchanged, flagged_deleted: number; skipped_by_author: {author, count}[]; truncated: boolean }`. `ExternalImportStatus = { last_attempt_at, last_success_at: string|null; last_error: string|null; last_result: ExternalImportResult|null }`. `FindingLinks = { eval_case: {id, owner_kind, owner_id}|null; skill_note: {skill_id, skill_name, version}|null }`. `FindingSkillDraft = { finding_id, source, text, change_note }`. `SkillUpdateInput` gets optional `from_finding: { finding_id: uuid }` (the `.refine` "Nothing to update" must still count it as a key). `PrReviewComment.user_type: z.enum(['User','Bot']).nullish()`. `FindingRecord` gets `source?`, `external_id?: number|null`, `html_url?`, `author?`, `flags?: ExternalFindingFlags`; `ReviewRecord` gets `source?`. `EvalCaseSource.finding_source: z.string().nullish()`.
- Package / Type: server + client / core (contracts)
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/external-findings.ts` (new), `client/src/vendor/shared/contracts/external-findings.ts` (new), and both copies of `contracts/platform.ts`, `contracts/review-api.ts`, `contracts/eval-pipeline.ts`, `contracts/skills.ts`, plus `server/test/external-findings-contract.test.ts` (new)
- Covers: AC-47, AC-64, AC-55 (field), AC-61 (field), AC-71 (field), AC-73 (shape), NF-8, NF-12
- Depends-on: -
- Acceptance: both copies byte-identical; the contracts test parses sample objects (default map valid, 21st mapping rejected, source `Bad Label` rejected, old `FindingRecord` fixture without new fields still valid) - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/vendor-shared-sync.test.ts test/external-findings-contract.test.ts` then `cd client && pnpm typecheck`.
- Gotchas: edit existing contracts only additively and identically; the guard blocks Bash that names the vendor/shared path, use Write/Edit (server/INSIGHTS.md:38). The client contract `.js` import specifiers need webpack `extensionAlias`, already configured (client/INSIGHTS.md:8), but open a page in the browser after the first VALUE import (T13).

### T2 DB schema + generated migration
- Action: `reviews`: add `source text not null default 'devdigest'` and partial unique index `reviews_pr_source_ext_uq` on `(pr_id, source)` where `source <> 'devdigest'`. `findings`: add `source text not null default 'devdigest'`, `external_id bigint (mode number) null`, `html_url text null`, `author text null`, `edited`, `outdated`, `deleted_on_github`, `body_cut` booleans default false, partial unique index `findings_review_external_uq` on `(review_id, external_id)` where `external_id is not null`. NEW table `pr_external_imports(pr_id uuid pk fk cascade, workspace_id fk cascade, last_attempt_at, last_success_at timestamptz null, last_error text null, last_result jsonb null)`. `skill_versions`: add `change_note text null`, `source_finding_id uuid null` (no FK, so deleting a review never blocks or rewrites skill history). Then run `pnpm db:generate` once.
- Package / Type: server / backend
- Skills: drizzle-orm-patterns
- Owned paths: `server/src/db/schema/reviews.ts`, `server/src/db/schema/skills.ts`, `server/src/db/schema/external-imports.ts` (new), `server/src/db/schema.ts` (add one `export *`), `server/src/db/migrations/0020_*.sql` + `migrations/meta/0020_snapshot.json` + `meta/_journal.json` (new / generated by `pnpm db:generate` only; no existing `.sql` is edited)
- Covers: AC-47, AC-50, AC-52, AC-54, AC-51, AC-49 (cut flag), AC-71 (change note storage), AC-73 (state storage)
- Depends-on: -
- Acceptance: `pnpm db:generate` creates exactly one new migration; `git diff --stat server/src/db/migrations` shows only new files plus the `_journal.json` line; existing agent findings read `source = 'devdigest'` after migrate; a second `db:generate` reports "nothing to migrate" - verify with `cd server && pnpm typecheck && pnpm db:generate && git status --short src/db/migrations`.
- Gotchas: never hand-edit migrations (AGENTS.md do-not-touch). If the implementer guard blocks `migrations/` writes from Bash, the main session runs `pnpm db:generate` (server/INSIGHTS.md:36,38). Partial indexes use `.where(sql\`...\`)` as in server/src/db/schema/eval.ts:57. Two branches can own migration 0020: use a private database for live checks (server/INSIGHTS.md:28). Do not run `db:migrate` on the shared DB.

### T3 GitHub port, adapter and mock (paged read, author type)
- Action: In the server-only port add `listAllReviewComments(repo, n, opts?: { limit?: number }) : Promise<{ comments: PrReviewComment[]; truncated: boolean }>` (default limit 500, up to 5 pages of 100, `truncated` true when a further page exists). Implement in `octokit.ts` (use `withRetry`/`withTimeout` per page, map `user.type` to `user_type`: `'User'`/`'Bot'`, anything else -> null). Also map `user_type` in the existing `listReviewComments` (additive). Extend `MockGitHubClient`: `comments` entries may carry `user_type`; options `listCommentsError`, `truncated`; counters `listCommentsCalls`; `createdComments` stays (tests assert it is empty after an import).
- Package / Type: server / backend (adapter)
- Skills: typescript-expert, security
- Owned paths: `server/src/vendor/shared/adapters.ts`, `server/src/adapters/github/octokit.ts`, `server/src/adapters/mocks.ts`, `server/test/github-review-comments.test.ts` (new)
- Covers: AC-49 (500 cap, truncated), AC-53 (error surfaces), AC-55 (user type), AC-56 (read-only mock proof)
- Depends-on: T1
- Acceptance: 3 pages of 100 -> 250 items, `truncated:false`; 6 pages -> 500 items, `truncated:true`; `user.type 'Organization'` -> `user_type null`; a thrown error propagates (not `[]`); `listReviewComments` behaviour unchanged - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/github-review-comments.test.ts test/adapters.test.ts`.
- Gotchas: `adapters.ts` is the allowed-drift server-only file (server/test/vendor-shared-sync.test.ts ALLOWED_DRIFT); do not copy it to the client. Every `GitHubClient` fake in `server/test/` must get the new method or typecheck-free fakes crash at runtime (`server/tsconfig.json` only covers `src/**`, server/INSIGHTS.md:63): grep `listReviewComments` in `server/test`.

### T4 Import rules: constants and pure helpers
- Action: New module folder `modules/external-findings/` with `constants.ts` (`IMPORT_MAX_COMMENTS=500`, `BODY_MAX=4000`, `TITLE_MAX=120`, `POLL_MAX_PRS=50`, `POLL_CONCURRENCY=4`, neutral values) and `helpers.ts`, all pure: `classifyComment(comment, prAuthor, sources)` -> `import {source, author}` or `skip {reason: 'reply'|'pr_author'|'unknown_bot'}` (root only; PR author compared case-insensitive; login in map -> its label; else `user_type 'User'` -> `human`; else unknown bot); `toFindingFields(comment)` (title = first non-empty line cut to 120, rationale cut to 4000 + `body_cut`, lines `line ?? original_line ?? 0`, `outdated = is_outdated`); `planImport(existing, incoming, fullFetch)` -> inserts / updates / unchanged / `deleted` flags (rationale changed -> `edited` true and sticky, decisions untouched; deleted flag only when `fullFetch`; flag cleared if the comment is back); `selectPrsForPoll(prs, states, now, max)` (open PRs, or closed/merged never imported or `updated_at` newer than `last_success_at`; oldest last import first, never-imported first; cap 50); `tallySkips`.
- Package / Type: server / core (pure)
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/external-findings/constants.ts` (new), `server/src/modules/external-findings/helpers.ts` (new), `server/test/external-findings-helpers.test.ts` (new)
- Covers: AC-46a, AC-48, AC-49, AC-51, AC-52, AC-54, AC-55, AC-55a, AC-65, NF-11, NF-12
- Depends-on: T1
- Acceptance: unit tests named after each rule: reply skipped; PR-author comment skipped (case-insensitive); `Copilot` -> `copilot`; `aikido-pr-checks[bot]` -> `aikido`; person -> `human`; unknown bot skipped and counted per author; missing `user_type` -> skipped; 5,000-char body -> 4,000 + cut; 300-char first line -> 120; `line` null -> `original_line`; both null -> 0; unchanged re-plan returns `{imported:0, updated:0}` (NF-11); body change -> `edited`; absent comment + full fetch -> deleted flag; absent comment + truncated -> no flag; poll selection with 3 PRs (open, closed unchanged, closed updated) and 60 PRs -> 50 - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/external-findings-helpers.test.ts`.
- Gotchas: helpers must not import Fastify, Drizzle or the container (onion rule). Imports use `.js` extensions (server/AGENTS.md).

### T5 Import repository
- Action: `ExternalFindingsRepository(db)` (workspace-scoped): `getPullWithRepo(ws, prId)`; `getSources(ws)` (reads settings key `external_review_sources`, `safeParse`, fall back to `DEFAULT_EXTERNAL_REVIEW_SOURCES`); `withImportLock(prId, fn)` (a transaction that runs `pg_advisory_xact_lock(hashtext(prId))`, so two imports of one PR run one after the other); `findExternalFindings(tx, prId)`; `upsertReview(tx, ws, prId, source)` (`INSERT ... ON CONFLICT` on the partial unique index, `kind 'review'`, null agent/run/verdict/score); `applyPlan(tx, plan)` (`INSERT ... ON CONFLICT (review_id, external_id) DO UPDATE`); `getState(prId)`, `saveState(prId, {...})`, `listStates(prIds)`.
- Package / Type: server / backend (infrastructure)
- Skills: drizzle-orm-patterns, onion-architecture
- Owned paths: `server/src/modules/external-findings/repository.ts` (new), `server/test/external-findings-repository.it.test.ts` (new)
- Covers: AC-50, AC-51, AC-52, AC-54, AC-65 (no review row for zero comments), AC-73 (state storage), NF-11
- Depends-on: T2, T4
- Acceptance: integration tests (Postgres container): import the same comment twice -> 1 finding, same id; two `Promise.all` imports -> 1 finding and 1 review; zero eligible comments -> 0 review rows; decision (`accepted_at`) survives an edit update; deleted flag set and cleared; repository never returns rows of another workspace - verify with `cd server && pnpm typecheck && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/external-findings-repository.it.test.ts`.
- Gotchas: no business rules in the repository (onion checklist); the decision logic stays in T4. Drizzle `onConflictDoUpdate` on a partial index needs `targetWhere`. A test `Container` with `db = {}` fails at runtime if a repository call is added to a path that tests stub (server/INSIGHTS.md:63).

### T6 Import service, routes, module registration
- Action: `ExternalFindingsService(container)` with `importForPr(workspaceId, prId)` and `importForPoll(workspaceId, repo, prs)`. Flow: PR + repo -> `container.github(repo.owner)` -> `listAllReviewComments` -> `planImport` -> transaction via `withImportLock` -> `saveState`. Errors: `WorkConfigError` (missing `GITHUB_TOKEN_WORK`) is rethrown unchanged (names the secret, no personal fallback, AC-57); any other token/GitHub failure -> `new AppError('EXTERNAL_IMPORT_UNAVAILABLE', ..., 502)`, DB findings untouched, state row records `last_error` (redacted message, no token); LLM and GitHub-write code are never imported. `importForPoll` selects PRs with `selectPrsForPoll`, runs them with concurrency 4, catches per PR, logs without secrets, returns `{ comments_imported, comments_failed }`. Routes: `POST /pulls/:id/comments/import` (no body, `nullish()` schema if any; rate limit `{max: 30, timeWindow: '1 minute'}`), `GET /pulls/:id/comments/import-status` -> `ExternalImportStatus`. Register in `modules/index.ts`.
- Package / Type: server / backend
- Skills: onion-architecture, fastify-best-practices, security
- Owned paths: `server/src/modules/external-findings/service.ts` (new), `server/src/modules/external-findings/routes.ts` (new), `server/src/modules/index.ts`, `server/test/external-findings-service.test.ts` (new), `server/test/external-findings.it.test.ts` (new)
- Covers: AC-46, AC-49, AC-50, AC-53, AC-55, AC-56, AC-57, AC-58, AC-60 (same accept route works on these ids), AC-63 (server half: import route + lookup fields), AC-65, AC-73, NF-10, NF-11
- Depends-on: T3, T4, T5
- Acceptance: service tests with `MockGitHubClient` (Copilot, Aikido, human, reply, unknown bot, PR author): counts and `skipped_by_author` as expected; second import -> `imported 0, updated 0`; mock throws -> `EXTERNAL_IMPORT_UNAVAILABLE` (502) and `reviews/findings` row counts unchanged, no deleted flag; secrets mock with only `GITHUB_TOKEN` for a work owner -> `config_error` with `details.secret == 'GITHUB_TOKEN_WORK'`; mock records 0 `createReviewComment` calls and exactly 1 `listAllReviewComments` call per import; a mock LLM injected into the container is called 0 times; PR with no comments -> zero counts, no review row; route returns 404 for another workspace's PR - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/external-findings-service.test.ts` and the IT command from T5 on `test/external-findings.it.test.ts`.
- Gotchas: the route must not touch `container.db` or `container.github()` (onion CRITICAL; the legacy pulls/polling routes do, do not copy). Fastify gives `null` for a bodyless POST (server/INSIGHTS.md:37). `reviews.it.test.ts`-style tests need `secrets: new MockSecretsProvider()` (server/INSIGHTS.md:59).

### T7 Poll integration
- Action: In `POST /repos/:id/poll` keep the PR-list sync exactly as is (server/src/modules/polling/routes.ts:33-65), make the upsert `.returning({id, number, status, updatedAt})`, then after `lastPolledAt` is saved call `ExternalFindingsService.importForPoll(...)` inside try/catch so a failure never changes the sync result. Response becomes `{ synced, reviewTriggered: false, comments_imported, comments_failed }` (additive).
- Package / Type: server / backend
- Skills: onion-architecture, fastify-best-practices
- Owned paths: `server/src/modules/polling/routes.ts`, `server/test/external-findings-poll.it.test.ts` (new)
- Covers: AC-46, AC-46a, AC-46b
- Depends-on: T6
- Acceptance: poll test with 3 PRs (one open, one closed and unchanged since last import, one whose import throws): the GitHub mock sees 2 list calls, the response still returns `synced: 3`, `comments_failed: 1`; PR rows are synced even when every import fails; a 60-PR poll imports 50 and leaves 10 for the next poll - verify with the IT command from T5 on `test/external-findings-poll.it.test.ts`, then `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`.
- Gotchas: the `routes-smoke` and existing poll tests may assert the exact response shape: update them only additively. This route is a known legacy (db in route); only add the one service call, do not refactor.

### T8 Reviews read, DTO fields and "no change to agent numbers"
- Action: (a) `reviews/helpers.ts`: `ReviewDtoFinding` gets `source`, `external_id`, `html_url`, `author`, `flags` (agent findings: `'devdigest'`, null, null, null, all false); `ReviewDto` gets `source`; `findingRowToDto(row)` reads the new columns (keep its signature, multi-agent/service.ts:62 calls it). (b) `reviews/findings.ts` and `service.ts`: accept/dismiss response is still `{ finding }` (now with the extra fields). (c) `pulls/routes.ts` score query: add `eq(t.reviews.source, 'devdigest')` (today the newest `kind 'review'` row wins, server/src/modules/pulls/routes.ts:129-137, so an external review with a null score would blank the PR list score). (d) `smart-diff/helpers.ts` `selectLatestReviews`: skip `source !== 'devdigest'` (server/src/modules/smart-diff/helpers.ts:14-26). (e) Check every other reader of `t.reviews`, `t.findings`, `reviewsForPull` (list: smart-diff/service.ts:26, multi-agent/repository.ts:64 which inner-joins `agent_runs` so external is already out) and report any other hit.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/reviews/helpers.ts`, `server/src/modules/reviews/findings.ts`, `server/src/modules/reviews/service.ts`, `server/src/modules/smart-diff/helpers.ts`, `server/src/modules/pulls/routes.ts`, `server/test/external-findings-reads.test.ts` (new), `server/test/external-findings-reads.it.test.ts` (new)
- Covers: AC-31, AC-33, AC-58, AC-60, AC-63 (server half: finding found by `source` + `external_id` in the reviews read), AC-64
- Depends-on: T1, T2
- Acceptance: unit: `findingRowToDto` of an agent row -> `source 'devdigest'`, flags all false; of an external row -> its fields; `selectLatestReviews` ignores an external review. IT: `GET /pulls/:id/reviews` returns `source`, `external_id`, `html_url`, `author`, `flags`; `POST /findings/:id/accept` then `dismiss` on one external finding keeps ONE row and clears the other timestamp (AC-33/AC-60); unknown id and another workspace's id -> 404 (AC-31); the PR list score and cost are the same before and after an import - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/external-findings-reads.test.ts test/reviews-helpers.test.ts` and the IT command from T5 on `test/external-findings-reads.it.test.ts`.
- Gotchas: Smart Diff's "latest per agent" rule is duplicated in the client (`DiffTab/helpers.ts`), change both together (server/INSIGHTS.md:48): the client half is T20. `reviews/service.ts` `reviewsForPull` already tolerates `agentId` null (service.ts:222-226).

### T9 Eval case from an external finding
- Action: `GET /findings/:id/eval-draft` accepts optional query `owner_kind` (`agent|skill`) and `owner_id`. For an agent finding nothing changes. For an external finding (`review.agentId` null, source != devdigest) the owner is required: without it -> 422 (`ValidationError`, `details.code 'eval_owner_required'`); owner must exist in the workspace. `findingFor` no longer throws for a null agent when the finding is external (server/src/modules/eval/case-service.ts:272). `POST /{agents|skills}/:id/eval-cases` with `finding_id`: for an external finding allow any existing agent or skill owner (today `owner.kind !== 'agent' || ctx.owner.id !== owner.id` -> 404, case-service.ts:131). `sourceFor` adds `finding_source` (the review's source, for all findings). `expectationFor` for an accepted external finding: `must_find`, severity from the finding, category `null` (`'external'` is not in `FindingCategory`). If an external finding has no file or `start_line < 1`, return 422 with the reason and create nothing (AC-70). Dismissed -> `must_not_flag` as for agent findings.
- Package / Type: server / backend
- Skills: onion-architecture, fastify-best-practices, zod
- Owned paths: `server/src/modules/eval/case-service.ts`, `server/src/modules/eval/routes.ts`, `server/test/eval-case-external.test.ts` (new)
- Covers: AC-34, AC-61, AC-70
- Depends-on: T1, T2
- Acceptance: accepted Copilot finding + `owner_kind=agent&owner_id=<agent>` -> draft `must_find` with `source.finding_source 'copilot'`; dismissed Aikido finding -> `must_not_flag` and status `draft`; no owner -> 422 `eval_owner_required`; finding with line 0 -> 422 naming the reason, nothing stored; save with a skill owner works; an agent finding still returns the same draft as before (existing `eval-case-service.test.ts` unchanged and green); an undecided finding is refused (existing `ACCEPT_OR_DISMISS_FIRST`, case-service.ts:273-274), which also means a `deleted_on_github` undecided finding never becomes a suggestion (AC-52) - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/eval-case-external.test.ts test/eval-case-service.test.ts test/eval-routes.test.ts`.
- Gotchas: case payload names differ from stored names (`diff`, `pr_meta`, `expected`; server/INSIGHTS.md:24). Eval tests use `CaseServiceContainer = Pick<Container,'db'|'reviewRepo'>` (case-service.ts:31): keep the structural type.

### T10 Add-to-skill draft and change note
- Action: (a) `GET /findings/:id/skill-draft` (skills module; workspace-scoped, 404 otherwise) -> `FindingSkillDraft`: `text` built by a pure helper from title, rationale (plain text, cut to 1,500 chars), `file:line`, source label and the GitHub link when it is an `https://github.com/` URL; `change_note = 'From finding <id> (source: <source>)'`. No LLM, no write. (b) `PUT /skills/:id` accepts `from_finding`: the service loads the finding (workspace-scoped, 404/422 if not found), then inside the existing update transaction writes `skill_versions.change_note` and `source_finding_id` for the new version (only when the body changed; a metadata-only update ignores it). (c) `SkillVersion` DTO returns `change_note`.
- Package / Type: server / backend
- Skills: onion-architecture, fastify-best-practices, drizzle-orm-patterns
- Owned paths: `server/src/modules/skills/routes.ts`, `server/src/modules/skills/service.ts`, `server/src/modules/skills/helpers.ts`, `server/src/modules/skills/repository.ts`, `server/test/skills-from-finding.test.ts` (new), `server/test/skills-from-finding.it.test.ts` (new)
- Covers: AC-71, AC-69 (server half)
- Depends-on: T1, T2
- Acceptance: unit: draft text contains title, file, line, source; a non-github `html_url` is left out; a `<script>` title stays inert text. IT: `GET skill-draft` writes nothing (skill version count unchanged); `PUT /skills/:id {body, from_finding}` creates version N+1 with `change_note` containing the finding id and source; `PUT` without `from_finding` unchanged; unknown finding id -> 404/422 and no new version; no skill in the workspace: the draft still returns (the client tells the owner to create a skill first, EC-39, nothing is created) - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/skills-from-finding.test.ts test/skills-helpers.test.ts` and the IT command from T5 on `test/skills-from-finding.it.test.ts` and `test/skills.it.test.ts`.
- Gotchas: skill name uniqueness and the body limit (`SKILL_BODY_MAX` 50,000, skills.ts contract) still apply: appended text that would exceed it -> existing 422. `GET /findings/:id/skill-draft` shares the `/findings/:id/...` prefix with reviews/eval routes: no path clash.

### T11 Finding links read (eval case / skill note indicator)
- Action: `GET /pulls/:id/finding-links` -> `FindingLinksResponse` (`Record<findingId, FindingLinks>`) for every finding of the PR that has an `eval_cases.source_finding_id` row or a `skill_versions.source_finding_id` row. New `FindingLinksRepository` (read-only joins) and `FindingLinksService`; the route only gets context and calls the service.
- Package / Type: server / backend
- Skills: onion-architecture, drizzle-orm-patterns
- Owned paths: `server/src/modules/reviews/finding-links.repository.ts` (new), `server/src/modules/reviews/finding-links.service.ts` (new), `server/src/modules/reviews/routes.ts`, `server/test/finding-links.it.test.ts` (new)
- Covers: AC-74
- Depends-on: T1, T2
- Acceptance: IT: after creating an eval case from a finding the map has `eval_case` for it; after a skill save with `from_finding` it has `skill_note` with the skill name and version; a finding with neither is absent; another workspace's PR -> 404 - verify with the IT command from T5 on `test/finding-links.it.test.ts`, then `cd server && pnpm typecheck`.
- Gotchas: T8 does not edit `reviews/routes.ts`, so ownership stays disjoint; do not add this method to `ReviewService` (T8 owns that file).

### T12 MCP: external reviews stay out of the Mason gate verdict
- Action: `types.ts` `Review` gets `source?: string`; `latestPerAgent` skips reviews whose `source` is set and not `'devdigest'` (without this, all external reviews share the key `agent_id: null` and appear as an agent called `undefined`; mcp-server/src/format.ts:61-68). `get_findings` agent-name error list uses the same filter. Do NOT add the finding `id` (that is AC-32, Part B).
- Package / Type: mcp-server / backend
- Skills: typescript-expert
- Owned paths: `mcp-server/src/format.ts`, `mcp-server/src/types.ts`, `mcp-server/test/external-source.test.ts` (new)
- Covers: AC-58
- Depends-on: -
- Acceptance: reviews `[agent review, copilot review with agent_id null]` -> `latestPerAgent` returns only the agent review and `compactReview` counts are unchanged - verify with `cd mcp-server && pnpm typecheck && pnpm test`.
- Gotchas: the mcp-server has no business logic by rule (mcp-server/AGENTS.md): this is a pure filter on the API response. The server's `GET /pulls/:id/reviews` keeps returning external reviews (the PR page needs them).

### T13 Client hooks
- Action: NEW `lib/hooks/external-findings.ts`: `externalKeys`; `useImportComments(prId)` (mutation, `POST /pulls/:id/comments/import`, invalidates `["reviews", prId]`, import status and finding links); `useImportOnOpen(prId)` (one call per prId per mount, no retry loop, errors only stored in the mutation state); `useImportStatus(prId)`; `useFindingLinks(prId)` (key under `["reviews", prId, "links"]` so finding actions refresh it by prefix, client/INSIGHTS.md:14); `useFindingSkillDraft(findingId, enabled)`. Edit `lib/hooks/eval.ts`: `useEvalDraft(findingId, enabled, owner?)` adds `owner_kind/owner_id` to the request and the key (`evalKeys.draft`), and a save invalidates finding links. Export the new file from `hooks/index.ts`. `useFindingAction` stays as is (it already invalidates `["reviews", prId]`, reviews.ts:153-155).
- Package / Type: client / ui (data)
- Skills: react-best-practices, typescript-expert
- Owned paths: `client/src/lib/hooks/external-findings.ts` (new), `client/src/lib/hooks/external-findings.test.tsx` (new), `client/src/lib/hooks/eval.ts`, `client/src/lib/hooks/index.ts`
- Covers: AC-46 (page open + button), AC-70 (owner param), AC-71 (draft hook), AC-73, AC-74
- Depends-on: T1
- Acceptance: tests with mocked fetch: `useImportOnOpen` posts once for one prId and again for a new prId; failure leaves previous `["reviews", prId]` data; `useEvalDraft` without owner requests the old URL (existing `eval.test.tsx` green), with owner appends the query - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/lib/hooks/external-findings.test.tsx src/lib/hooks/eval.test.tsx`.
- Gotchas: a contract VALUE import needs a real browser check (client/INSIGHTS.md:8); no fetch in components (frontend-architecture rule 3). `pnpm test -- <path>` does not filter, use `pnpm exec vitest run <path>` (client/INSIGHTS.md:24).

### T14 Client shared helpers, messages, grouping logic
- Action: NEW `client/src/lib/external-findings.ts`: `sourceOf(f|review)` (`?? 'devdigest'`), `isExternal`, `safeCommentUrl(url)` (returns the URL only if it starts with `https://github.com/` and parses; else null, AC-66), `isHiddenDeleted(f)` (`deleted_on_github` and undecided). NEW `messages/en/externalFindings.json` with ALL strings of T15-T19 (group headings, counts, filter labels, flags `edited / outdated / deleted on GitHub / cut`, import status, empty-state texts for the three cases, retry, add-to-skill, owner picker, "create a skill first"). NEW `SourceGroups/helpers.ts`: `splitReviews(reviews)` (agent reviews vs external), `groupExternalBySource(reviews)`, `countDecisions(findings)` (`open/accepted/dismissed`), `applyFilter(reviews, {sources, decisions})`, `emptyReason(source, {hasRun, importStatus, importError})`.
- Package / Type: client / ui (logic)
- Skills: frontend-architecture, react-best-practices, typescript-expert
- Owned paths: `client/src/lib/external-findings.ts` (new), `client/src/lib/external-findings.test.ts` (new), `client/messages/en/externalFindings.json` (new), `client/src/app/repos/[repoId]/pulls/[number]/_components/SourceGroups/helpers.ts` (new), `client/src/app/repos/[repoId]/pulls/[number]/_components/SourceGroups/helpers.test.ts` (new)
- Covers: AC-62, AC-66, AC-68, AC-72, AC-75 (text source), AC-59 (url rule)
- Depends-on: T1
- Acceptance: `safeCommentUrl('javascript:alert(1)')`, `'http://github.com/x'`, `'https://github.com.evil.io/x'` -> null, `'https://github.com/o/r/pull/1#discussion_r5'` -> kept; counts per source never include another source's findings (AC-62); filter by source `['copilot']` and decision `['open']` changes both cards and counts; `emptyReason` returns "no run" / "nothing imported" / "import failed"; the JSON has no `{` ICU braces outside real placeholders (client/INSIGHTS.md:31) - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/lib/external-findings.test.ts "src/app/repos/[repoId]/pulls/[number]/_components/SourceGroups/helpers.test.ts"`.
- Gotchas: all UI text must be in messages (frontend-architecture rule 4, NF-7). No `{{` or stray braces in the JSON.

### T15 AddToSkillButton component
- Action: NEW shared component `components/add-to-skill-button/` (used by FindingCard on the PR page and multi-agent columns = 2+ routes): button "Add to skill" -> modal (portalled to `document.body`, client/INSIGHTS.md:17) -> loads `useFindingSkillDraft`, lists `useSkills()` in a labelled select, editable textarea with the draft, Save calls `useUpdateSkill` with `{ body: currentBody + "\n\n" + text, from_finding: { finding_id } }` (current body from `useSkill(id)`), then closes. Nothing is saved until Save. No skills -> text "create a skill first" with a link to `/skills`, no create. Text rendered as plain text in the textarea; focus trap/Esc follow the kit Modal limits (client/INSIGHTS.md:26).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/add-to-skill-button/AddToSkillButton.tsx` (new), `client/src/components/add-to-skill-button/AddToSkillButton.test.tsx` (new), `client/src/components/add-to-skill-button/helpers.ts` (new), `client/src/components/add-to-skill-button/index.ts` (new)
- Covers: AC-69, AC-71, AC-74, AC-75
- Depends-on: T13, T14
- Acceptance: open modal -> draft text visible, `PUT` NOT called; edit text + Save -> one `PUT /skills/:id` with `from_finding` and the edited text appended; Cancel -> no request; zero skills -> message and no select; buttons have text labels, select has a label, error shown with `role="alert"` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/add-to-skill-button`.
- Gotchas: `Toggle` and kit `Modal` a11y gaps (client/INSIGHTS.md:26); a kit Modal inside a muted card needs a portal (client/INSIGHTS.md:17). Use `fireEvent`, not user-event (client/INSIGHTS.md:28).

### T16 TurnIntoEvalButton: owner choice for external findings
- Action: For a finding with `sourceOf(f) !== 'devdigest'`, clicking "Turn into eval case" first shows a small picker (agents from `useAgents`, skills from `useSkills`; labelled select) and only then calls `useEvalDraft(findingId, true, owner)`; the `EvalCaseEditor` opens as today with `draft.owner_*`. Agent findings keep the exact old flow (no picker). A 422 from the draft route is shown as the reason in a `role="alert"` and nothing is created (AC-70). The button stays disabled until the finding is decided (existing rule).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/turn-into-eval-button/TurnIntoEvalButton.tsx`, `client/src/components/turn-into-eval-button/helpers.ts`, `client/src/components/turn-into-eval-button/TurnIntoEvalButton.test.tsx`, `client/src/components/turn-into-eval-button/OwnerPicker.tsx` (new)
- Covers: AC-69, AC-70, AC-61 (source reaches the draft via T9), AC-75
- Depends-on: T13, T14
- Acceptance: agent finding -> no picker, request URL has no owner query (old test unchanged); external accepted finding -> picker, after choosing an agent the draft request carries `owner_kind=agent&owner_id=..`; 422 body shown and no editor; undecided external -> button disabled with hint - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/turn-into-eval-button`.
- Gotchas: tests that render `FindingCard` need the `eval` messages in the intl provider (client/INSIGHTS.md:16).

### T17 FindingCard: source badge, flags, link, actions, indicators
- Action: In `FindingCard.tsx` (props stay backward compatible, new optional `links?: FindingLinks`): for an external finding show a text badge with the source name (not colour only), the author login, a comment link only when `safeCommentUrl(html_url)` is not null (rel `noopener noreferrer`, target `_blank`), flags as text chips (`edited`, `outdated`, `deleted on GitHub`, `cut`), no `CategoryTag` and no `ConfidenceNum`, and the body as PLAIN text (`white-space: pre-wrap` in a `div`, never `<Markdown>`); agent findings render exactly as before. Add `AddToSkillButton` next to accept / dismiss / `TurnIntoEvalButton` for every source (AC-69). If `links.eval_case` / `links.skill_note` exist show text chips "Eval case exists" / "Skill note: <name> v<n>". Cards keep working in `FindingsPanel` and multi-agent columns (no required new props).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx`, `.../FindingCard/styles.ts`, `.../FindingCard/constants.ts`, `.../FindingCard/helpers.ts`, `.../FindingCard/FindingCard.test.tsx`
- Covers: AC-59, AC-60, AC-66, AC-69, AC-74, AC-75
- Depends-on: T14, T15
- Acceptance: body `<img src=x onerror=alert(1)>` renders as text and no `img` element exists; `html_url: 'http://evil'` -> no link element; each flag renders its text; an agent finding still shows category tag and confidence; accept/dismiss on a Copilot card calls `POST /findings/:id/accept|dismiss`; `links` chips shown - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/FindingCard"`.
- Gotchas: `CategoryTag` with category `external` must never be rendered (unknown key in the UI map). Existing multi-agent tests that render `FindingCard` must stay green.

### T18 SourceGroup component (one source group)
- Action: NEW `SourceGroups/_components/SourceGroup/`: a `<section>` with a heading (`<h3>` = source name), counts as text ("open N, accepted N, dismissed N"), the import status line (importing / imported at <time> / failed, from `useImportStatus` + the import mutation state), a "Retry import" button, the list of `FindingCard` (hiding `isHiddenDeleted`), and the per-source empty state (text from `emptyReason`) with a retry action for "import failed". Findings already stored stay visible while an import runs or has failed. Cards get `links` from `useFindingLinks`. Accept/dismiss go through `useFindingAction` and the counts update at once (cache invalidation of `["reviews", prId]`; optimistic update optional).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/SourceGroups/_components/SourceGroup/SourceGroup.tsx` (new), `.../SourceGroup/SourceGroup.test.tsx` (new), `.../SourceGroup/styles.ts` (new), `.../SourceGroup/index.ts` (new)
- Covers: AC-59, AC-62, AC-67, AC-72, AC-73, AC-74, AC-75
- Depends-on: T13, T14, T17
- Acceptance: heading role `heading` with the source name; counts text; failed import -> "failed" text + retry button, stored cards still rendered; empty group shows the matching reason (no run / nothing imported / failed); a deleted-on-GitHub undecided finding is not listed, a decided one is; accepting a card moves the counts (open -1, accepted +1) - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/SourceGroups/_components"`.
- Gotchas: pass `undefined`, not `[]`, to a list while its query loads (client/INSIGHTS.md:19); check `isError` even when data exists (client/INSIGHTS.md:9).

### T19 SourceGroups container and Findings tab integration
- Action: NEW `SourceGroups/SourceGroups.tsx` (+ `index.ts`, `styles.ts`, `SourceFilterBar`): the filter bar (sources: all or several; decision: open / accepted / dismissed; state shown by text) and the groups: the existing DevDigest agent runs (`ReviewRunAccordion`, as today, only reviews with source `devdigest`) plus one `SourceGroup` per present external source - ALWAYS rendered for `copilot`, `aikido`, `human` so an empty source shows its empty state. Edit `FindingsTab.tsx` to replace the "Review runs" block (FindingsTab.tsx:141-169) with `<SourceGroups ... />`. Edit `ReviewRunAccordion.tsx` header to show open/accepted/dismissed counts via `countDecisions`. Edit `page.tsx` to call `useImportOnOpen(prId)` once the PR id is known; add an "Import comments" button in the tab (calls `useImportComments`). `OverviewTab`/`selectLatestReview` need no change (an external review has no verdict, `_hooks/latestReview.ts:13`), add a regression test.
- Package / Type: client / ui
- Skills: frontend-architecture, next-best-practices, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/SourceGroups/SourceGroups.tsx` (new), `.../SourceGroups/SourceGroups.test.tsx` (new), `.../SourceGroups/index.ts` (new), `.../SourceGroups/styles.ts` (new), `.../SourceGroups/_components/SourceFilterBar/` (new), `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsTab/FindingsTab.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewRunAccordion/ReviewRunAccordion.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_hooks/latestReview.test.ts`
- Covers: AC-46 (page open, button), AC-58 (external reviews not shown as agent runs), AC-67, AC-68, AC-69, AC-72, AC-73, AC-75
- Depends-on: T13, T14, T17, T18
- Acceptance: one agent run + copilot + aikido + human findings -> one heading per source with its count; source filter `copilot` hides agent runs and other groups and changes counts; decision filter `open` hides decided cards; the import hook is called once on open; "Import comments" posts once; filter controls are reachable by Tab, group names are headings; the agent accordion list and Live review/Timeline sections still render (existing `FindingsPanel` and tab tests green) - verify with `cd client && pnpm typecheck && pnpm test`.
- Gotchas: after this task open the PR page in a browser (client/INSIGHTS.md:8) and check nothing 500s (client/INSIGHTS.md:42). The `.next/types` typecheck race while `next dev` runs (client/INSIGHTS.md:30).

### T20 DiffTab: external findings out of the "latest per agent" rule
- Action: `selectLatestFindings` ignores reviews whose `source` is set and not `'devdigest'` (client twin of T8(d)).
- Package / Type: client / ui (logic)
- Skills: typescript-expert
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/helpers.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/helpers.test.ts`
- Covers: AC-58
- Depends-on: T1
- Acceptance: new test: an external review is not part of the result and agent buckets are unchanged; existing `selectLatestFindings` tests green - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/DiffTab"`.
- Gotchas: keep in step with `server/src/modules/smart-diff/helpers.ts` (server/INSIGHTS.md:48).

### T21 Docs: API map
- Action: Add the new routes to `server/README.md` API map (`POST /pulls/:id/comments/import`, `GET /pulls/:id/comments/import-status`, `GET /pulls/:id/finding-links`, `GET /findings/:id/skill-draft`, eval-draft owner query, poll result fields) and the new Settings key.
- Package / Type: server / docs
- Skills: -
- Owned paths: `server/README.md`
- Covers: (documentation of AC-46, AC-47, AC-64, AC-70, AC-71)
- Depends-on: T6, T7, T9, T10, T11
- Acceptance: every route named above appears once in the API map - verify with `cd server && grep -c "comments/import" README.md`.
- Gotchas: only Markdown; no INSIGHTS.md edits here (the `engineering-insights` step runs at the end of the session).

## Parallel groups
Multi-agent: `[T1, T2, T12]` -> `[T3, T4, T8, T9, T10, T11, T13, T14, T20]` -> `[T5, T15, T16]` -> `[T6, T17]` -> `[T7, T18]` -> `[T19]` -> `[T21]`
Single-agent (one pass, topological): T1, T2, T12, T4, T3, T5, T6, T7, T8, T9, T10, T11, T13, T14, T20, T15, T16, T17, T18, T19, T21.
Owned paths are disjoint inside every group. `server/src/db/migrations/` is touched only by T2.

## Testing strategy
- Server unit (no Docker): `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`. New: `external-findings-contract`, `github-review-comments`, `external-findings-helpers`, `external-findings-service`, `external-findings-reads`, `eval-case-external`, `skills-from-finding`.
- Server integration (Docker/Colima): `cd server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` (server/INSIGHTS.md:57). New: `external-findings-repository`, `external-findings`, `external-findings-poll`, `external-findings-reads`, `skills-from-finding`, `finding-links`. Use `secrets: new MockSecretsProvider()` and an `openrouter` mock or blank `OPENROUTER_API_KEY` (server/INSIGHTS.md:59,60).
- Sync: `server/test/vendor-shared-sync.test.ts` stays green (T1, again at the end).
- MCP: `cd mcp-server && pnpm typecheck && pnpm test`.
- Client: `cd client && pnpm typecheck && pnpm test` (final whole-suite run after T19).
- NF-10: the mock counts `listAllReviewComments` calls (1 per import), `createReviewComment` (0) and the injected LLM mock (0).
- Not planned: `e2e/` (manual browser check of the PR page in T19).

## Risks & mitigations
1. Copilot coding-agent PRs: PR author is `Copilot`, so AC-55a skips all its comments. Follows the spec literally; owner decision needed.
2. A new `reviews` row per PR and source can leak into code that assumes `agent_id` or `score`: audited readers are T8(c)(d)(e), T12, T20; the final review must grep again for `t.reviews` / `reviewsForPull` / `ReviewRecord`.
3. Poll duration: the import runs in the background after the PR list is saved; the poll answers at once with `comments_import_queued: true` (changed after review 2026-12-20). Mitigation: concurrency 4, adapter timeout per call, no retry on 429, claim window of 2 minutes against double polls.
4. GitHub rate limit or a missing token on a personal repo turns every poll import into `comments_failed`: only logged, never raised; the page shows "failed" with retry.
5. `category: 'external'` is not in `FindingCategory` (findings.ts:14). The enum is NOT widened (keeps LLM structured output unchanged); DTO casts, UI never renders the category tag for external findings, eval expectations use `category: null`.
6. Migration number 0020 can clash with another branch (server/INSIGHTS.md:28).
7. `GET /settings` returns raw rows, not defaults (settings/routes.ts:25-30): defaults live in the service. There is no Settings UI for the login map in this plan (PUT validates it).
8. Only inline review comments are read (spec Non-goals).

## Traceability (every Part A AC)
| AC | Tasks | Tests |
|---|---|---|
| AC-31 | T8 | reads.it: unknown / other-workspace finding -> 404, response keeps `{ finding }` |
| AC-33 | T8 | reads.it: accept then dismiss keeps one row |
| AC-34 | T9 | eval-case-external: external finding read by the same eval-draft code |
| AC-46 | T6, T7, T13, T19 | external-findings.it import route; poll test; useImportOnOpen once; import button |
| AC-46a | T4, T7 | helpers selectPrsForPoll; poll.it 2 list calls for 3 PRs, 50 cap |
| AC-46b | T7 | poll.it failing PR -> `comments_failed 1`, sync intact |
| AC-47 | T1, T2, T4, T8 | contract default map; reads `source` on agent findings |
| AC-48 | T4 | helpers reply skipped |
| AC-49 | T3, T4, T6 | github-review-comments 500 cap + truncated; helpers title 120, body 4000 + cut |
| AC-50 | T2, T5, T6 | repository.it same comment twice, parallel imports |
| AC-51 | T4, T5 | helpers body change -> edited; repository.it decision kept |
| AC-52 | T4, T5, T9 | helpers deleted only on full fetch; eval-case-external undecided refused |
| AC-53 | T3, T6 | service GitHub throws -> `EXTERNAL_IMPORT_UNAVAILABLE`, DB unchanged |
| AC-54 | T4, T5 | outdated flag, not dismissed |
| AC-55 | T3, T4, T6 | user_type; human / unknown bot; skipped_by_author |
| AC-55a | T4 | PR author (case-insensitive) and reply skipped |
| AC-56 | T3, T6 | `createdComments` empty; static import check |
| AC-57 | T6 | work owner with only `GITHUB_TOKEN` -> `details.secret GITHUB_TOKEN_WORK` |
| AC-58 | T6, T8, T12, T19, T20 | LLM mock 0 calls; PR list score unchanged; mcp filter; DiffTab helpers; no agent accordion for external |
| AC-59 | T14, T17, T18 | FindingCard badge, author, link, flags, plain text |
| AC-60 | T6, T8, T17 | accept/dismiss on external finding; FindingCard calls routes |
| AC-61 | T1, T9 | `finding_source 'copilot'`, accepted = must_find, dismissed = must_not_flag |
| AC-62 | T14, T18 | counts per source never mixed |
| AC-63 (server half) | T6, T8 | import route; `source` + `external_id` in the reviews read |
| AC-64 | T1, T8 | additive fields on agent and external findings |
| AC-65 | T4, T5, T6 | no comments -> zero counts, no review row |
| AC-66 | T14, T17 | `safeCommentUrl`; no link for `http://` |
| AC-67 | T18, T19 | one heading and count per source |
| AC-68 | T14, T19 | applyFilter; filter changes cards and counts |
| AC-69 | T10, T15, T16, T17, T19 | four actions on every card |
| AC-70 | T9, T13, T16 | 422 for line 0; reason shown, nothing created |
| AC-71 | T1, T2, T10, T15 | draft writes nothing, save creates version with note; no PUT until Save |
| AC-72 | T14, T18, T19 | emptyReason; three empty states |
| AC-73 | T5, T6, T13, T18 | import-status; importing / imported at / failed + retry |
| AC-74 | T11, T13, T17, T18 | finding-links.it; chips; counts move at once |
| AC-75 | T14, T15, T16, T17, T18, T19 | roles (heading, button, alert), text states, messages file only |

AC covered: 36/36 (NF-8, NF-10, NF-11, NF-12 covered by T1, T6, T5/T4).

## Red-flags check
- DAG: every `Depends-on` points to an earlier group; no cycles.
- Owned paths disjoint inside each parallel group (T8 and T11 both live in `modules/reviews/` but own different files).
- Every AC has at least one task; every task has `Covers:`, exact paths and a runnable check.
- Do-not-touch respected: migrations only via `pnpm db:generate` (T2), no lock files, no `.env`, no `server/clones/`; shared contracts changed in BOTH copies in one task (T1) with `vendor-shared-sync.test.ts` in acceptance; `adapters.ts` stays server-only.
- Read-only toward GitHub and no LLM call in the import path.

## Rulings (controller, 2026-12-20)
- AC-71: draft text plus the existing skill editor (owner approved 2026-12-20, modelled on the conventions skill-draft flow).
- AC-55a / Risk 1: the PR-author skip applies only when the PR author is a person (user_type User). On a bot-authored PR (e.g. Copilot coding agent) comments are classified by the source map as usual. Cost if wrong: a few extra findings, all dismissable.
- Spec gaps 2-12 accepted as written above.

---

# Part B1 - Mason board, ticket page, inbox list (read-only) + flow-engine `--json`
Spec: specs/2026-12-19-mason-cockpit/spec.md (status approved). Planned 2026-12-20 on branch `feat/mason-board` (DevDigest, from `personal`, Part A merged) and flow-engine branch `feat/status-inbox-json` (from main).
Execution mode: the DAG works for multi-agent (one implementer per task, per group) and for single-agent (topological order below). Implementers are Sonnet, one task per agent.

## B1 Recommendations
1. The `--json` shape is fixed by AC-42 / AC-43, so the DevDigest tasks do NOT wait for the flow-engine tasks: they use `MockMasonCli` and fake executables. Only the live check (B1-T15) needs both sides.
2. One adapter file per concern: process runner in `adapters/mason/`, port + zod DTOs in ONE new contract file `contracts/mason.ts` (same pattern as the web-fetch port, `server/src/vendor/shared/contracts/web-fetch.ts` + `Container.webFetch`, container.ts:127-131, `MockWebFetchClient`, mocks.ts:411-423). Zero new dependencies: `node:child_process`, `node:fs`, `node:os`, `node:path` and the already installed `zod`.
3. Keep the cockpit module fully DB-free (changed 2026-12-20, owner decision D2): the CLI path comes from env `FLOW_ENGINE` only, read once at server start into `AppConfig` (AC-9); there is NO `mason_cli_path` setting, no `repository.ts`, no `settings` read. A static test proves no `db`, `t.` table or `db/schema` import exists in `modules/mason/*` (AC-7).
4. Put the inbox "files / choices / depth" from `explain` per ticket that has open items (spec Inputs table); the adapter limits reads to 2 at once (NF-3), the service caches 10 s (AC-7), so the inbox page costs at most N explain calls per 10 s.
5. B2 should extend the port with a `write` method and add `contracts/mason-actions.ts` (a NEW file); B1 deliberately defines the full `MasonErrorCode` enum and the HTTP status table now, so B2 does not edit the B1 contract.

## B1 Overview
Mason (flow-engine) gets two additive read commands, `status --json` and `inbox --json`. DevDigest gets a `mason` server module that runs the Mason CLI as a child process (no shell, argument array, 15 s timeout, 4 MiB cap, process-group kill, zod-validated output, redacted errors) behind a port, and three read-only routes: board, ticket, inbox. The client gets three pages (`/mason`, `/mason/tickets/[key]`, `/mason/inbox`) that refresh every 30 s and show clear states for every error code. No route changes Mason state. Mason stays the single writer; no ticket data is stored in DevDigest.

## B1 Requirements (exact AC set, ids copied from the spec, no rewording; text is in spec.md)
**In B1 (25 ACs):** AC-1, AC-2, AC-3, AC-4 (B1 half), AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-40, AC-41, AC-42, AC-43, AC-44, AC-45. Also NF-1, NF-2, NF-3 (read part), NF-4, NF-5, NF-6, NF-7, NF-8.

**Not in B1 (B2, 17 ACs):** AC-20, AC-21, AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28, AC-29, AC-30, AC-32, AC-35, AC-36, AC-37, AC-38, AC-39. (AC-31, AC-33, AC-34 and the server half of AC-63 are Part A. Check: 36 Part A + 25 B1 + 17 B2 = 78 = every AC of the spec incl. AC-46a, AC-46b, AC-55a.)

Borderline decisions (one line each):
- AC-4: B1 builds the runner with an allowlist of the read verbs `status`, `inbox`, `explain` only and tests that `approve` / `run` are refused; the write verbs are added in B2 (additive).
- AC-5: the key pattern is enforced in B1; the item-id pattern is exported and unit-tested in B1 but only used by B2 actions.
- AC-8: literally "phase 1 only"; it is the B1 state (a test proves only GET routes exist under `/mason`).
- AC-13: the 15 s read timeout is B1; the 60 s `approve` timeout and cancel are AC-27 (B2).
- AC-15: exit 2 / exit 3 / other apply to reads in B1; `MASON_ITEM_CLOSED` and the per-key write guard are B2 (AC-24, AC-25). The `MasonErrorCode` enum already lists all codes.
- AC-19: B1 because it is a read-only list (`inbox --json` + `explain`). It shows choices as plain text; Approve / Reject buttons and "copy terminal command" are AC-20 = B2.
- AC-9 (changed 2026-12-20, owner decision D2): the CLI path is env `FLOW_ENGINE` only, read once at server start (`AppConfig.masonCliPath`), default `$HOME/flow-engine/bin/flow-engine`; never from a setting the API can change (`PUT /settings` has no login). There is no `mason_cli_path` setting anywhere. The adapter checks the file is executable and a regular file (`stat.isFile()`), else `MASON_NOT_INSTALLED`; the error page shows the resolved path and tells to set `FLOW_ENGINE`.
- AC-6 (changed 2026-12-20, owner decision D1): the CLI gets an allowlisted environment only (`PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TMPDIR`, `TERM`, `REPOS_ROOT`, `FLOW_*` except `FLOW_DRY_RUN`, from the base env, plus `FLOW_HOME` when configured); never `*_API_KEY`, `*_TOKEN`, `DATABASE_URL`. See Risk B1-2.
- AC-45: B1 because it only reads the `skipped` array of AC-44.
- AC-29 and `mason_writes_enabled`: B2 (no write route exists in B1).

## B1 Affected modules & contracts
Shared contracts (BOTH copies, `server/src/vendor/shared/` and `client/src/vendor/shared/`, B1-T3 only):
- NEW `contracts/mason.ts`: `MASON_KEY_RE` (`/^[A-Z]+-\d+$/`), `MASON_ITEM_ID_RE` (`/^[A-Za-z0-9-]{1,40}$/`), `MasonTokens`, `MasonBoardItem`, `MasonBoard` (`{ tickets, skipped: {key, reason}[] }`), `MasonTicket` (the `explain.v1` object, mirroring `/Users/voievodskyi/flow-engine/src/contracts/explain.ts` field by field: child `{id, repo, title, status, pr: number|null, dependsOn}`; open `{id, kind, child: string|null, title, createdAt, files, choices, depth: 'deep'|'short'}`; trap `{code, command?, say, fix?}`; `next: {command, paid, why} | null`; `route?`; `tokens` non-null; enums `kind` / `stage` / `status` / `choices` / trap `code` as plain `z.string()` so a new Mason value does not break the page; objects NOT strict so unknown fields are ignored; `schema` literal `'explain.v1'`), `MasonInboxListItem` / `MasonInboxList` (the CLI shape of AC-43), `MasonInboxItem` / `MasonInbox` (`{ items }`, with files, choices, depth, spec shape), `MasonErrorCode` (all 9 codes of the spec), `MasonErrorDetails` (`{ cliPath?, flowHome?, exitCode?, excerpt? }`), and the port `MasonCli` (`read(cmd: MasonReadCommand): Promise<unknown>`, `MasonReadCommand = {cmd:'status'} | {cmd:'inbox'} | {cmd:'explain'; key: string}`; the CLI path is NOT a call option: the adapter holds it from config).
- NO change to `contracts/platform.ts` and no `mason_cli_path` setting (owner decision D2, AC-9): `SettingsKnown` stays untouched.

Server (`server/src/`): NEW `platform/mason-errors.ts`, NEW `platform/redact-text.ts`, `platform/config.ts` (additive: env `FLOW_ENGINE` -> `AppConfig.masonCliPath?: string | null`, read once in `loadConfig`), NEW `adapters/mason/{constants,process-cli,index}.ts`, `adapters/mocks.ts` (add `MockMasonCli`), `platform/container.ts` (getter `masonCli` + override), NEW module `modules/mason/{constants,helpers,service,routes}.ts` (no repository), `modules/index.ts` (one import + entry), `client/src/lib/providers.tsx` (one-line `silentError` check).
Client (`client/src/`): NEW `lib/hooks/mason.ts` (+ export in `hooks/index.ts`), NEW `lib/mason.ts`, NEW `components/mason-error-state/`, NEW `components/mason-refresh-bar/`, NEW pages `app/mason/page.tsx`, `app/mason/inbox/page.tsx`, `app/mason/tickets/[key]/page.tsx` with `_components/`, NEW `messages/en/{masonCommon,masonBoard,masonTicket,masonInbox}.json`, `vendor/ui/nav.ts` (new MASON section) + `messages/en/shell.json` (`nav.mason`).
flow-engine (worktree `/Users/voievodskyi/flow-engine-b1`, not the live `/Users/voievodskyi/flow-engine`): NEW `src/contracts/board.ts`, NEW `src/commands/board.ts`, `src/store/trace.ts` (add `usageTotals`), `src/cli.ts` (wire `--json`), `README.md`, NEW tests.
Docs: `server/README.md` (API map), `client/README.md` (UI route map).

## B1 Architecture
```mermaid
sequenceDiagram
  participant UI as client /mason pages
  participant R as mason routes (GET only)
  participant S as MasonService
  participant P as Container.masonCli (port)
  participant A as ProcessMasonCli (adapter)
  participant CLI as flow-engine (child process)
  participant Home as FLOW_HOME
  UI->>R: GET /mason/board | /mason/tickets/:key | /mason/inbox
  R->>S: one service call (key validated by zod params)
  S->>S: 10 s in-memory cache (never persisted)
  S->>P: read({cmd:'status'|'inbox'|'explain'})
  P->>A: spawn(cliPath from FLOW_ENGINE, args[], no shell, env = allowlist + FLOW_HOME, detached)
  A->>CLI: status --json | inbox --json | explain KEY --json
  CLI->>Home: read only
  CLI-->>A: JSON (<= 4 MiB, <= 15 s) / exit 0, 2, 3, other
  A-->>S: parsed JSON, or MasonCliError(code)
  S->>S: zod parse (BAD_OUTPUT), explain.schema check (UNSUPPORTED_SCHEMA)
  S-->>UI: DTO or { error: { code, message, details } }
```
Layers (onion): contract + port (domain/ports, `vendor/shared`) -> `helpers.ts` pure (cache, merge, validation) -> `service.ts` (port from Container; no repository, no DB) -> `routes.ts` (context + one service call). The adapter in `adapters/mason/` is the only code that imports `node:child_process`; `modules/mason/` imports no adapter, no `node:child_process`, no `node:fs`.

Error to HTTP table (planner decision; `MasonCliError extends AppError`, body `{ error: { code, message, details } }`): `MASON_NOT_INSTALLED` 503, `MASON_HOME_MISSING` 503, `MASON_TIMEOUT` 504, `MASON_BAD_OUTPUT` 502, `MASON_UNSUPPORTED_SCHEMA` 502, `MASON_BUSY` 409, `MASON_CLI_ERROR` 502, `MASON_ITEM_CLOSED` 409 (B2), `MASON_WRITES_DISABLED` 403 (B2). Unknown ticket (`explain` exit 2 with stderr `no such ticket:`, flow-engine src/cli.ts:640-643) -> `NotFoundError` 404 (`not_found`). `explain` on an old-flow folder also prints `no such ticket:` (src/cli.ts:639-642), so it is a 404 too. Only an invalid `state.json` (`InvalidRecordError`, src/cli.ts:857-861) and any other non-zero exit is "any other non-zero exit" -> `MASON_CLI_ERROR` with the redacted stderr tail, home folder shown as `~` (AC-15).

Shapes decided here:
- `status --json`: `{ "tickets": [{ "key", "kind", "stage", "park": string|null, "openItems": number, "tokens": {"input","output","cacheRead","cacheWrite"}, "costUsd": number }], "skipped": [{ "key", "reason" }] }`. `park` = `state.parked?.reason ?? null` (same source as explain, src/commands/explain.ts:134). `costUsd` = the `$` figure of `usageColumn` (src/store/trace.ts:136-162): sum of `llm.costUsd` over trace lines that have tokens; 0 when none.
- `inbox --json`: `{ "items": [{ "id", "ticket", "kind", "title", "createdAt" }] }` in `listInbox()` order (src/inbox/inbox.ts:28-38).
- Env passed to the CLI (AC-6, NF-5, owner decision D1): an allowlist taken from the base env: `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TMPDIR`, `TERM`, `REPOS_ROOT` and `FLOW_*` except `FLOW_DRY_RUN`; plus `FLOW_HOME` when configured. Never `*_API_KEY`, `*_TOKEN`, `DATABASE_URL`; nothing from the DevDigest secrets store.
- CLI path (AC-9, owner decision D2): env `FLOW_ENGINE` only, read once at server start into `AppConfig.masonCliPath`, default `$HOME/flow-engine/bin/flow-engine`. No `mason_cli_path` setting.
- Board DTO redaction (AC-18): after the zod parse, the service runs `redactText(s, Infinity)` over every string of the DTO (titles, park, says, why, files, skipped reasons), but not `key`, `id`, `schema`.
- Error details shown to the browser (AC-40): only `cliPath` (MASON_NOT_INSTALLED) and `flowHome` with the user's home replaced by `~` (MASON_HOME_MISSING).

## B1 Tasks
Prefix `B1-` avoids a clash with Part A task ids. Tasks B1-T1 and B1-T2 live in the flow-engine repo and work ONLY in the git worktree `/Users/voievodskyi/flow-engine-b1` (branch `feat/status-inbox-json`, `node_modules` symlinked) - NEVER in `/Users/voievodskyi/flow-engine`, which is the owner's live Mason on main. All other tasks are in DevDigest.

### B1-T1 flow-engine: board contract and builders
- Action: NEW `src/contracts/board.ts`: zod `StatusJson` (`{ tickets: [...], skipped: [{key, reason}] }`) and `InboxJson` (`{ items: [...] }`) exactly as in the Shapes above, strict objects. NEW `src/commands/board.ts`: `buildStatusJson(clock)` iterates ticket folders: for each key from `listTicketKeys()` it calls `readState(key)` in try/catch (failure -> `skipped` with `reason` = first line of the message, the flow-home path replaced by `FLOW_HOME`, passed through the existing redact helper in `src/contracts/redact.ts`, cut to 200 chars; no stack, no issues array); additionally every KEY-shaped folder under `<FLOW_HOME>/tickets` WITHOUT a `state.json` is listed under `skipped` (AC-44 "old flow"), using the engine's own rules: reuse `isEngineOwned` (src/cli.ts:255-261) and the KEY regex (src/cli.ts:58); a folder with non-engine files and no `state.json` -> reason `old-flow`; other folders without `state.json` -> reason `no state.json`. Tickets sorted by key. `buildInboxJson()` maps `listInbox()` to `{id, ticket, kind, title, createdAt}`. In `src/store/trace.ts` ADD `usageTotals(key)` returning `{ tokens: {input, output, cacheRead, cacheWrite}, usd }` using the same lines and rule as `usageColumn` (lines with `llm.tokens`); a trace that cannot be read gives zeros, never throws. Do NOT change `usageColumn`.
- Package / Type: flow-engine / backend
- Skills: zod, typescript-expert
- Owned paths: `/Users/voievodskyi/flow-engine-b1/src/contracts/board.ts` (new), `/Users/voievodskyi/flow-engine-b1/src/commands/board.ts` (new), `/Users/voievodskyi/flow-engine-b1/src/store/trace.ts`, `/Users/voievodskyi/flow-engine-b1/test/board-json.test.ts` (new) (the git worktree, see Gotchas; `src/cli.ts` is only read here, to reuse `isEngineOwned`: export it if needed in T2)
- Covers: AC-42, AC-43, AC-44
- Depends-on: -
- Acceptance: tests (no network, invented fixtures, a comment before every assertion, flow-engine AGENTS.md rules) in a temp `FLOW_HOME`: two valid tickets, one with `appendTrace` llm lines -> `tokens` equal the numbers inside `usageColumn(key)` text and `costUsd.toFixed(2)` equals its `~$` figure (e.g. `~$0.50`); a ticket without trace -> zeros, `costUsd 0` (EC-34); one `state.json` with invalid content, one folder with non-engine files and no `state.json` (reason `old-flow`) and one empty KEY folder without `state.json` (reason `no state.json`) -> all in `skipped` with short one-line reasons, the valid tickets still listed; reason contains no newline and no absolute FLOW_HOME path; output parses with `StatusJson`; `buildInboxJson` lists only open items - verify with `cd /Users/voievodskyi/flow-engine-b1 && pnpm typecheck && pnpm exec vitest run test/board-json.test.ts test/cli.test.ts test/decisions.test.ts`.
- Gotchas: work only in the worktree `/Users/voievodskyi/flow-engine-b1` (branch `feat/status-inbox-json`), never in `/Users/voievodskyi/flow-engine` (the owner's live Mason on main). Contracts change additively only (flow-engine AGENTS.md "Rules"); `usageColumn` is pinned to `'  60.0k tokens (out 2.0k, cache write 8.0k, read 50.0k, ~$0.50 at API prices)'` (test/decisions.test.ts:93): reuse that fixture shape for the equality test. Estimated budget-cap lines have no tokens and count in neither (src/store/trace.ts:133-135). The repo has source scans for forbidden words (test/cli-pr.test.ts): do not add the words `push`, `merge`, `pr create` to `src/`.

### B1-T2 flow-engine: wire `status --json` and `inbox --json`, README
- Action: In `src/cli.ts` `mainIn`: `case 'status'` - if `rest.includes('--json')`: print `JSON.stringify(buildStatusJson(clock), null, 2)` via `out`, nothing on stderr, return 0 (src/cli.ts:622-631); otherwise the existing code path untouched. `case 'inbox'` - same for `--json` with `buildInboxJson()` (src/cli.ts:702-704). The `--dry-run` + `--json` check goes in `main()` just before the `dryListing` dispatch at src/cli.ts:278 (`main()` strips `--dry-run` at src/cli.ts:220-221, so `mainIn` cannot see it): `if (dryRun && (args[0] === 'status' || args[0] === 'inbox') && args.includes('--json'))` -> print `usage: flow-engine status|inbox --json does not support --dry-run` to stderr and return 2 (the cockpit never passes `--dry-run`; `dryListing` stays text-only). The same applies when `FLOW_DRY_RUN=1` is in the env. Update the usage string at src/cli.ts:841 (`status [--json] | inbox [--json]`). README.md: update the CLI line (README.md:36) and add one bullet after the `explain` bullet (README.md:47) describing both outputs, `skipped`, `costUsd` as the "at API prices" figure (notional on a subscription) and exit 0.
- Package / Type: flow-engine / backend
- Skills: typescript-expert
- Owned paths: `/Users/voievodskyi/flow-engine-b1/src/cli.ts`, `/Users/voievodskyi/flow-engine-b1/README.md`, `/Users/voievodskyi/flow-engine-b1/test/cli-board-json.test.ts` (new) (worktree, never `/Users/voievodskyi/flow-engine`)
- Covers: AC-42, AC-43, AC-44
- Depends-on: B1-T1
- Acceptance: FIRST (before any edit of `cli.ts`) write the text goldens in `cli-board-json.test.ts` and run them on the UNCHANGED `cli.ts`: `status` text (usage column, `DOCKER_NOTE`, `triageWaiting` with a fixed clock) and `inbox` text; they must pass before and after the change. Pin also: `explain NOPE-1 --json` exits 2 and stderr starts with `no such ticket:`. Then, with a temp `FLOW_HOME` and invented tickets: (1) `status` text output is byte-identical to the golden string written from the format at src/cli.ts:626 (also after a `status --json` call in the same test file); (2) `status --json` stdout is one JSON object that parses with `StatusJson`, stderr is `''`, exit 0, with one broken ticket in `skipped` and the others listed; (3) `inbox` text identical to golden, `inbox --json` parses with `InboxJson`; (4) `--dry-run status --json` exits 2, and `FLOW_DRY_RUN=1` with `status --json` also exits 2; (5) `explain` tests (test/cli-explain.test.ts) unchanged and green - verify with `cd /Users/voievodskyi/flow-engine-b1 && pnpm typecheck && pnpm test`.
- Gotchas: work only in `/Users/voievodskyi/flow-engine-b1`, never in the live `/Users/voievodskyi/flow-engine`. The usage-string test(s) in test/cli.test.ts may pin the old usage text: update them only if they fail and say so in the report. `status` today prints a stderr warning for a broken ticket (src/cli.ts:628); keep that for the text path, never in `--json`. Do not push the branch; the owner decides (AGENTS.md "Never push or merge without the owner's OK").

### B1-T3 Shared contract `mason.ts` (both copies)
- Action: Create `contracts/mason.ts` as listed in "B1 Affected modules & contracts", identical in both copies. `MasonTicket` mirrors `/Users/voievodskyi/flow-engine/src/contracts/explain.ts` field by field (shape in "B1 Affected modules & contracts"). No `mason_cli_path` and no `platform.ts` edit (owner decision D2). Contract test.
- Package / Type: server + client / core (contracts)
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/mason.ts` (new), `client/src/vendor/shared/contracts/mason.ts` (new), `server/test/mason-contract.test.ts` (new)
- Covers: AC-1, AC-3, AC-5, AC-14 (schema), AC-19 (shape), AC-42, AC-43, AC-44, NF-8
- Depends-on: -
- Acceptance: `mason-contract.test.ts`: a canned `status --json` object with two tickets and one skipped parses (`MasonBoard`); the CLI-shaped `tokens` and `costUsd` may also be `null` in `MasonBoardItem` (spec shape); a canned `explain.v1` object (children with `pr: null` and a number, open items with `child: null`, `files`, `choices`, `depth`, traps with and without `command` / `fix`, `next` with `paid`, and `next: null`) parses and an extra unknown field (also inside a child, an open item and a trap) is ignored; a new enum value (`stage: 'future-stage'`) still parses; `schema: 'explain.v2'` does not parse `MasonTicket`; `MASON_KEY_RE` accepts `ABC-123`, rejects `abc-1`, `ABC-1; rm -rf`, `ABC-1\n`, `../x`; `MASON_ITEM_ID_RE` accepts `ABC-1-12`, rejects 41 chars and `a b`; both copies byte-identical - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/vendor-shared-sync.test.ts test/mason-contract.test.ts test/contracts.test.ts` then `cd client && pnpm typecheck`.
- Gotchas: the guard blocks Bash that names the vendor/shared path: use Write/Edit (server/INSIGHTS.md:39). Do not edit any other existing contract (`platform.ts` stays untouched). A contract VALUE import in the client needs the webpack `extensionAlias` and a browser check (client/INSIGHTS.md "extensionAlias" entry, 2026-12-02): B1-T10 does the browser check. `^[A-Z]+-\d+$` must use `\z`-safe handling: JS `$` does not match before a trailing newline, but `ABC-1\n` is still rejected because `\d+$` without the `m` flag fails on it; the test pins this.

### B1-T4 Server platform helpers: Mason errors and text redaction
- Action: NEW `platform/mason-errors.ts`: `class MasonCliError extends AppError` with a static status table (the Error-to-HTTP table above), constructor `(code: MasonErrorCode, message: string, details?: MasonErrorDetails)`. NEW `platform/redact-text.ts`: pure `redactText(input: string, maxChars: number): string` - masks `sk-...`, `ghp_/gho_/ghs_/github_pat_...`, `Bearer ...`, `xox[abp]-...`, `ATATT...`, `key|token|secret|password = value` pairs and e-mail-like strings, and also the patterns of flow-engine `src/contracts/redact.ts` (`x-access-token`, URL credentials `scheme://user:pass@`, `Basic ...`, `AKIA...`, PEM blocks), drops control characters except `\n`, then keeps the LAST `maxChars` characters with a leading `...` when cut (stderr tail); `excerptHead(input, maxChars)` keeps the first characters (stdout excerpt). `maxChars` may be `Infinity` (no cut; used by the service for every DTO string, AC-18). Both return plain text, never throw.
- Package / Type: server / core (pure)
- Skills: security, typescript-expert
- Owned paths: `server/src/platform/mason-errors.ts` (new), `server/src/platform/redact-text.ts` (new), `server/test/mason-redact.test.ts` (new)
- Covers: AC-14 (excerpt <= 300), AC-15 (stderr tail <= 300), AC-18, NF-4
- Depends-on: B1-T3
- Acceptance: unit tests: a fake token `ghp_` + 30 chars, `sk-ant-api03-...`, `Bearer abc.def`, `password=hunter2`, `owner@example.com`, a URL `https://user:pw@host/x`, `x-access-token:abc123`, `Basic dXNlcjpwdw==`, a fake `AKIA` + 16 chars and a PEM block inside a string are all absent from the output; `redactText(s, Infinity)` does not cut a long clean string; output length <= `maxChars` (+ the 3-char `...` marker counted inside the limit); a 5,000-char input gives exactly `maxChars` chars; control chars removed; `MasonCliError('MASON_BUSY', ...)` has `statusCode 409` and `code 'MASON_BUSY'` and every code of the enum has a status - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/mason-redact.test.ts`.
- Gotchas: do NOT reuse `modules/eval/redact.ts` (it is first-line-only and eval-specific, server/src/modules/eval/redact.ts:11-37) and do not import from `modules/*` into `platform/`. Use only fake secrets in tests (server never logs real keys, AGENTS.md).

### B1-T5 Server adapter: ProcessMasonCli, MockMasonCli, container wiring
- Action: NEW `adapters/mason/constants.ts` (`READ_TIMEOUT_MS = 15_000`, `MAX_STDOUT_BYTES = 4 * 1024 * 1024`, `MAX_STDERR_BYTES = 64 * 1024`, `MAX_CONCURRENT_READS = 2`, default CLI path `join(homedir(), 'flow-engine', 'bin', 'flow-engine')`, default home `join(homedir(), 'flow')`, `ENV_ALLOWLIST` names and prefixes), `platform/config.ts` (additive: `FLOW_ENGINE: z.string().optional()` -> `AppConfig.masonCliPath?: string | null`, `||` so an empty value means unset, read once in `loadConfig` = server start), NEW `adapters/mason/process-cli.ts` implementing `MasonCli` from the contract, NEW `adapters/mason/index.ts`. Behaviour of `read(cmd)`: (1) CLI path = constructor option `cliPath` (from `config.masonCliPath`) ?? default; NO setting, no per-call path (AC-9, owner decision D2); it must be absolute, `fs.access(X_OK)` and `stat.isFile()` (a directory or a non-regular file is refused) else `MASON_NOT_INSTALLED` with `details.cliPath`; (2) `FLOW_HOME` = `env.FLOW_HOME ?? default`; not an existing directory -> `MASON_HOME_MISSING` with `details.flowHome` (home shown as `~/...`); (3) args: `['status','--json']`, `['inbox','--json']`, `['explain', key, '--json']`; `key` re-checked with `MASON_KEY_RE` (defence in depth, `ValidationError` 422) before any spawn; the allowlist is a closed switch over `cmd.cmd` (anything else cannot be built); never `--dry-run`; (4) `spawn(cliPath, args, { shell: false, detached: true, stdio: ['ignore','pipe','pipe'], env })` where `env` = only the allowlisted names from `baseEnv` (`PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TMPDIR`, `TERM`, `REPOS_ROOT`, `FLOW_*` except `FLOW_DRY_RUN`) plus `FLOW_HOME` when configured (AC-6, NF-5, owner decision D1); `baseEnv` defaults to `process.env` and is injectable; (5) the 15 s timeout starts AT SPAWN, not when the read is queued behind the 2-read semaphore; on timeout kill the process group (`process.kill(-pid, 'SIGKILL')`) -> `MASON_TIMEOUT`; (6) stdout over 4 MiB -> kill group -> `MASON_BAD_OUTPUT`; (7) exit 0 -> `JSON.parse`, failure -> `MASON_BAD_OUTPUT` with `excerptHead(stdout, 300)` and, when stdout is not JSON, the hint "update flow-engine (status --json / inbox --json need a newer version)" (EC-33); exit 2 with stderr starting `no such ticket:` and cmd `explain` -> `NotFoundError('Ticket not found')`; exit 3 -> `MASON_BUSY`; every other non-zero exit or spawn error -> `MASON_CLI_ERROR` with `redactText(stderr, 300)` tail and `details.exitCode`; before redaction the user's home folder is replaced by `~` in the stderr tail (`InvalidRecordError` prints absolute paths, AC-40); (8) at most 2 reads at once (small FIFO semaphore). `adapters/mocks.ts`: `MockMasonCli` (`implements MasonCli`) with options `{ status?, inbox?, explain?: Record<string, unknown> }` where a value may be an `Error` to throw, plus `calls: MasonReadCommand[]`. `platform/container.ts`: `ContainerOverrides.masonCli?: MasonCli` and `get masonCli()` (lazy `new ProcessMasonCli()`), same pattern as `webFetch` (container.ts:127-131).
- Package / Type: server / backend (infrastructure)
- Skills: onion-architecture, security, typescript-expert
- Owned paths: `server/src/adapters/mason/constants.ts` (new), `server/src/adapters/mason/process-cli.ts` (new), `server/src/adapters/mason/index.ts` (new), `server/src/adapters/mocks.ts`, `server/src/platform/container.ts`, `server/src/platform/config.ts`, `server/test/helpers/mason-fake-cli.ts` (new), `server/test/mason-cli-adapter.test.ts` (new)
- Covers: AC-4 (B1 half), AC-5, AC-6, AC-9, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-18, AC-40, AC-41, NF-2, NF-3 (read part), NF-4, NF-5
- Depends-on: B1-T3, B1-T4
- Acceptance: `mason-fake-cli.ts` writes small `#!/bin/sh` executables into a temp dir (cleaned in `afterEach`); tests (skipped on `win32`): path with spaces and `;` stays one argv entry; `status` / `inbox` / `explain ABC-1` argv equals `['status','--json']`, ... (fake CLI logs `"$@"`); `approve` cannot be requested (type + runtime guard test with a cast); bad key `ABC-1; rm -rf` -> 422 and the fake CLI log is empty; env passed to the fake (`env` dumped to a file): with an injected base env that has `ANTHROPIC_API_KEY=fake`, `GITHUB_TOKEN=fake`, `DATABASE_URL=x`, `FLOW_DRY_RUN=1` plus allowed names (`PATH`, `HOME`, `LANG`, `LC_ALL`, `REPOS_ROOT`, `FLOW_FOO`), none of the four forbidden ones reaches the fake CLI and the dump deep-equals the allowlisted subset plus `FLOW_HOME` (NF-5, AC-6); `loadConfig({ FLOW_ENGINE: '/x/y' }).masonCliPath === '/x/y'`, empty or unset -> default path; missing file, a non-executable file and a directory (executable bit set) -> `MASON_NOT_INSTALLED` with `details.cliPath`; with 3 reads and a 2-slot semaphore the third read's timeout clock starts at its spawn (fake CLI: first two sleep 200 ms, `timeoutMs` 300, the third still succeeds); missing home -> `MASON_HOME_MISSING`; exit 2 + `no such ticket: ABC-9` -> 404; exit 2 other text -> `MASON_CLI_ERROR`, and a stderr with an absolute home path shows `~` in the message; exit 3 -> `MASON_BUSY` 409; fake that `sleep`s with `timeoutMs` set to 300 -> `MASON_TIMEOUT` and the spawned grandchild PID (written by the script) is dead after the call; garbage stdout -> `MASON_BAD_OUTPUT` with <= 300-char excerpt; 5 MiB stdout -> `MASON_BAD_OUTPUT`; stderr containing `ghp_` + 30 chars -> the fake token is absent from the error message, `details` and captured logs (NF-4); 5 parallel reads -> never more than 2 running at once (fake CLI records start/end markers) - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/mason-cli-adapter.test.ts test/adapters.test.ts`.
- Gotchas: `server/tsconfig.json` includes only `src/**`, so test fakes are not typechecked (server/INSIGHTS.md:65): after adding `masonCli` to `Container`, grep `server/test` for hand-built `Container` objects (none should need it, the getter is lazy). `timeoutMs`, `maxStdoutBytes` and `baseEnv` must be constructor options so tests are fast; production defaults come from the constants. The server dev watcher restarts on edits (server/INSIGHTS.md:67): do not run live Mason calls while agents edit `server/`.

### B1-T6 Server module core: constants, pure helpers (no repository)
- Action: NEW `modules/mason/constants.ts` (`CACHE_TTL_MS = 10_000`, `ISSUE_EXCERPT_MAX = 300`). NEW `modules/mason/helpers.ts`, all pure: `isValidKey`, `isValidItemId` (re-export of the contract regex logic), `class TtlCache` (injectable clock; `get(key, loader)` returns the fresh value within TTL, shares one in-flight promise per key, never stores a rejected promise, `clear(prefix?)`), `mergeInbox(list: MasonInboxListItem[], tickets: Map<string, MasonTicket>): MasonInboxItem[]` (files / choices / depth from `ticket.open` matched by item id; an item missing in `explain` gets `files: []`, `choices: []`, `depth: 'short'`; sorted newest first by `createdAt`, ties by `id`), `zodIssueExcerpt(error)` (paths and messages only, no input values, <= 300 chars). There is NO `repository.ts` and no settings read (AC-9, owner decision D2).
- Package / Type: server / core + backend
- Skills: onion-architecture, drizzle-orm-patterns, typescript-expert
- Owned paths: `server/src/modules/mason/constants.ts` (new), `server/src/modules/mason/helpers.ts` (new), `server/test/mason-helpers.test.ts` (new)
- Covers: AC-5, AC-7, AC-19 (merge, newest first), NF-3 (cache + in-flight share)
- Depends-on: B1-T3
- Acceptance: unit tests with a fake clock: second `get` within 10 s does not call the loader; after 10.1 s it does; two concurrent `get` share one loader call; a rejected loader is not cached; `mergeInbox` with two tickets sorts newest first and fills files/choices/depth, and defaults an item missing from `explain`; `zodIssueExcerpt` never contains the offending input value (feed a fake token as a bad value); `isValidKey` / `isValidItemId` table - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/mason-helpers.test.ts`.
- Gotchas: helpers must not import Fastify, Drizzle, the container or `node:fs` (onion rule); no file of the module imports `db/schema` (a static test in B1-T7 enforces it). Imports use `.js` extensions (server/AGENTS.md).

### B1-T7 Server module: service, routes, registration
- Action: NEW `modules/mason/service.ts`: `MasonService(container)` (no repository, no DB) with `getBoard()`, `getTicket(key)`, `getInbox()`. ONE `MasonService` per plugin (like external-findings/routes.ts:15), never per request, so the 10 s cache is shared. Each: `raw = await cache.get(<cacheKey>, () => container.masonCli.read(cmd))` with cache keys `board:<cliPath>`, `inbox:<cliPath>`, `explain:<KEY>:<cliPath>` (`cliPath` = `container.config.masonCliPath ?? default`); board: `MasonBoard.safeParse(raw)` else `MasonCliError('MASON_BAD_OUTPUT', zodIssueExcerpt)`; ticket: if `raw.schema` is not `'explain.v1'` -> `MASON_UNSUPPORTED_SCHEMA` (message names the value, redacted <= 100 chars), else `MasonTicket.safeParse` (fail -> `MASON_BAD_OUTPUT`); inbox: `MasonInboxList.safeParse`, then `getTicket` for each distinct ticket that has an open item (the adapter limits to 2 parallel reads), then `mergeInbox`. Partial failure: if `explain` for one ticket fails with `not_found`, `MASON_CLI_ERROR` or `MASON_BAD_OUTPUT`, that ticket's items keep the defaults (`files: []`, `choices: []`, `depth: 'short'`); `MASON_NOT_INSTALLED`, `MASON_HOME_MISSING` and `MASON_TIMEOUT` fail the whole inbox. AC-18: after the zod parse, every returned DTO (board, ticket, inbox) goes through `redactText(s, Infinity)` over every string value (titles, park, says, why, files, skipped reasons) but NOT `key`, `id`, `schema`. Nothing is written anywhere. NEW `modules/mason/routes.ts` (`GET /mason/board` -> `MasonBoard`, `GET /mason/tickets/:key` with params `z.object({ key: z.string().regex(MASON_KEY_RE) })` -> `MasonTicket`, `GET /mason/inbox` -> `MasonInbox`; each route: `getContext` + one service call; response schemas from the contract; NO post / put / patch / delete); each GET route gets `config.rateLimit` like the other routes. Register `mason` in `modules/index.ts`.
- Package / Type: server / backend
- Skills: onion-architecture, fastify-best-practices, zod, security
- Owned paths: `server/src/modules/mason/service.ts` (new), `server/src/modules/mason/routes.ts` (new), `server/src/modules/index.ts`, `server/test/mason-service.test.ts` (new), `server/test/mason-routes.test.ts` (new), `server/test/mason-routes.it.test.ts` (new)
- Covers: AC-1, AC-2 (server data), AC-3, AC-4 (B1 half), AC-5, AC-7, AC-8, AC-14, AC-15, AC-16 (via adapter error pass-through), AC-17 (server returns strings untouched, no HTML building), AC-18, AC-19, AC-40, AC-41, AC-44, AC-45 (skipped passes through), NF-1 (cache), NF-8
- Depends-on: B1-T5, B1-T6
- Acceptance: `mason-service.test.ts` (fake repo + `MockMasonCli`, no DB): board with 2 tickets + 1 skipped returned unchanged; mock returns `{}` -> `MASON_BAD_OUTPUT` with no partial data; explain with `schema: 'explain.v2'` -> `MASON_UNSUPPORTED_SCHEMA`; explain 404 passes through; mock error `MASON_TIMEOUT` / `MASON_BUSY` pass through with their codes; two calls within 10 s -> `MockMasonCli.calls` has 1 entry, after the clock moves 11 s -> 2; inbox over two tickets, one with 2 open items -> `explain` called once per ticket that has open items, items newest first, files/choices/depth filled; a title `<img src=x onerror=alert(1)>` comes back byte-identical (plain data); AC-18: a fake `ghp_` + 30 chars token and `a@b.example` in a ticket title and in a trap `say` are NOT in the response, while the `<img>` title stays byte-identical, and `key` / `id` / `schema` are unchanged; cache keys: `getTicket('ABC-1')` then `getTicket('ABC-2')` -> 2 `MockMasonCli.calls` with different results (not one shared entry); inbox partial failure, one test per case: `explain` fails with `not_found`, with `MASON_CLI_ERROR` and with `MASON_BAD_OUTPUT` -> that ticket's items still listed with `files []`, `choices []`, `depth 'short'`; `MASON_NOT_INSTALLED`, `MASON_HOME_MISSING` and `MASON_TIMEOUT` -> the whole inbox fails with that code; static checks (read the module sources): no import of `node:child_process`, `node:fs`, `adapters/`, `fetch`, `db/schema`, no `t.` table and no `container.db` anywhere in `modules/mason/*`; no `writeFile` / `appendFile`; routes file contains no `app.post` / `.put(` / `.patch(` / `.delete(`. `mason-routes.test.ts` (no DB, like test/blast-routes.test.ts): `GET /mason/tickets/abc` -> 422 `validation_error` before any service/DB access; `POST /mason/board`, `POST /mason/tickets/ABC-1`, `PUT /mason/inbox` -> 404 (AC-8). `mason-routes.it.test.ts` (Docker): `buildApp` with `masonCli: new MockMasonCli(...)` and `secrets: new MockSecretsProvider()`: the three GET routes return 200 with the contract shape; two `app.inject` calls of the same route within 10 s -> 1 `MockMasonCli` call (one service per plugin); `MASON_NOT_INSTALLED` mock -> 503 with body `error.code` and `error.details.cliPath` only (no env) - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/mason-service.test.ts test/mason-routes.test.ts` and `cd server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/mason-routes.it.test.ts`.
- Gotchas: the route must not touch `container.db` or `container.masonCli` (onion CRITICAL, the legacy pulls/polling routes do: do not copy). The service needs no DB, so a `Container` with `db = {}` is fine here (server/INSIGHTS.md:65). `ValidationError` is 422 (server/INSIGHTS.md:33). In `it` tests set a blank `OPENROUTER_API_KEY` (reference: server/INSIGHTS.md:62) or use mocks (server/INSIGHTS.md:59,60). Register the module with one import + one entry (server/src/modules/index.ts).

### B1-T8 Client hooks
- Action: NEW `client/src/lib/hooks/mason.ts`: `masonKeys` (`["mason","board"]`, `["mason","ticket",key]`, `["mason","inbox"]`), `useMasonBoard()`, `useMasonTicket(key)` (enabled only when the key matches `MASON_KEY_RE`), `useMasonInbox()`. Each is `useQuery` over `api.get` with `refetchInterval: 30_000`, `refetchIntervalInBackground: false`, `staleTime: 0`, `retry: false` (errors must show at once; the page has a retry button). `refetchInterval` is a function: `(q) => q.state.status === 'error' ? false : 30_000`, so a failing CLI is not polled. Each hook sets `meta: { silentError: true }`, and `client/src/lib/providers.tsx` `QueryCache.onError` gets a one-line check (`if (query.meta?.silentError) return;`) so 5xx do not toast every 30 s (the page shows `MasonErrorState` instead). Manual refresh: each hook returns `refresh = () => q.refetch({ cancelRefetch: false })` (React Query 5 cancels the running request by default; with `false` one request stays in flight). Export from `hooks/index.ts`.
- Package / Type: client / ui (data)
- Skills: react-best-practices, typescript-expert
- Owned paths: `client/src/lib/hooks/mason.ts` (new), `client/src/lib/hooks/mason.test.tsx` (new), `client/src/lib/hooks/index.ts`, `client/src/lib/providers.tsx`
- Covers: AC-1, AC-3, AC-10, AC-19 (data), NF-6
- Depends-on: B1-T3
- Acceptance: with mocked `api.get` and fake timers: board is fetched once on mount; after 30 s a second fetch; while the first request is still pending an interval tick adds no second request (`get` call count stays 1); `refresh()` during a pending request keeps that one request in flight (`get` count stays 1, the first request is not cancelled); `useMasonTicket('abc')` makes no request; a rejected `ApiError` is exposed as `error`, not retried and, after the failure, 30 s ticks make no new request (interval is `false` in error state); a failing board query does not call the global toast (`meta.silentError`; test the `QueryCache.onError` check) - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/lib/hooks/mason.test.tsx`.
- Gotchas: no fetch in components (frontend-architecture rule 3). `pnpm test -- <path>` does not filter (client/INSIGHTS.md "vitest path filter" entry, 2026-12-08): use `pnpm exec vitest run <path>`. React Query default `staleTime` is 30 s app-wide (client/src/lib/providers.tsx:28), hence `staleTime: 0`. `["mason", ...]` keys stay under their own root so Part A `["reviews", ...]` invalidation never touches them.

### B1-T9 Client shared pieces: helpers, error state, refresh bar, common messages
- Action (the refresh bar calls the hook's `refresh` = `refetch({ cancelRefetch: false })`, see B1-T8): NEW `client/src/lib/mason.ts` (pure): `needsOwner(item)` (`openItems > 0 || park !== null`), `sortBoard(tickets)` (needs-owner first, then key), `filterBoard(tickets, 'all' | 'needs')`, `formatUsd(n | null)` (`$0.50`, `-` for null), `totalTokens(tokens | null)`, `masonErrorKind(error)` (maps `ApiError.code`: `MASON_NOT_INSTALLED`, `MASON_HOME_MISSING`, `MASON_TIMEOUT`, `MASON_BAD_OUTPUT`, `MASON_UNSUPPORTED_SCHEMA`, `MASON_BUSY`, `MASON_CLI_ERROR`, `not_found`, `network_error`, else `unknown`). NEW `client/src/components/mason-error-state/` (`MasonErrorState.tsx`, `index.ts`, test): props `{ error: unknown; onRetry: () => void }`, container `role="alert"`, text per kind from `masonCommon.json`, for NOT_INSTALLED the resolved `details.cliPath` and the instruction "set the environment variable FLOW_ENGINE and restart the server" (no setting exists), for HOME_MISSING the folder from `details.flowHome`, for BUSY "another run holds the ticket", for BAD_OUTPUT the redacted excerpt as plain text (server already cut it) and, for old CLIs, the update hint; a "Retry" button on every kind except `not_found`. NEW `client/src/components/mason-refresh-bar/` (`MasonRefreshBar.tsx`, `index.ts`, test): "Refresh" button (disabled while fetching, `aria-busy`) and "Updated <time>" text from `dataUpdatedAt`. NEW `client/messages/en/masonCommon.json` (error texts, Refresh, Retry, Updated, Loading, back links).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/lib/mason.ts` (new), `client/src/lib/mason.test.ts` (new), `client/src/components/mason-error-state/MasonErrorState.tsx` (new), `client/src/components/mason-error-state/MasonErrorState.test.tsx` (new), `client/src/components/mason-error-state/index.ts` (new), `client/src/components/mason-refresh-bar/MasonRefreshBar.tsx` (new), `client/src/components/mason-refresh-bar/MasonRefreshBar.test.tsx` (new), `client/src/components/mason-refresh-bar/index.ts` (new), `client/messages/en/masonCommon.json` (new)
- Covers: AC-2 (filter logic), AC-9 (path shown on error), AC-11, AC-12, AC-13 (retry), AC-14, AC-15 (busy / not found texts), AC-17, AC-40 (only cliPath / flowHome shown), NF-6, NF-7
- Depends-on: B1-T3
- Acceptance: helpers: `needsOwner` table, `sortBoard` order, `formatUsd(null)`, error mapping per code; component tests with `NextIntlClientProvider messages={{ masonCommon }}`: NOT_INSTALLED shows the path and the `FLOW_ENGINE` instruction (no mention of a setting); HOME_MISSING shows the folder; TIMEOUT shows a Retry button that calls `onRetry`; BAD_OUTPUT excerpt `<img src=x onerror=alert(1)>` is text and no `img` element exists; container has `role="alert"`; refresh bar button is disabled while fetching and has a text label - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/lib/mason.test.ts src/components/mason-error-state src/components/mason-refresh-bar`.
- Gotchas: all text from `masonCommon.json`, no `{{` or stray braces (client/INSIGHTS.md "MALFORMED_ARGUMENT" entry, 2026-12-17); render CLI strings only as React text children, never `dangerouslySetInnerHTML`; `fireEvent`, not user-event (client/INSIGHTS.md "user-event" entry); used by 3 routes, so it lives in `src/components/` (frontend-architecture "2+ routes").

### B1-T10 Client: board page `/mason`
- Action: NEW `client/src/app/mason/page.tsx` (thin: renders `<MasonBoardView />`, pattern `app/ci-runs/page.tsx`), NEW `app/mason/_components/MasonBoardView/` (`MasonBoardView.tsx`, `index.ts`, `styles.ts`, `MasonBoardView.test.tsx`, `_components/SkippedNote/`, `_components/TicketRow/` as needed), NEW `client/messages/en/masonBoard.json`. The view: wrapped in `AppShell` like `CiRunsView`; heading; `MasonRefreshBar`; link to the inbox; filter buttons "All" / "Needs you" (`aria-pressed`); a table (real `<table>`, header cells) with key (link to `/mason/tickets/<key>`), kind, stage, park reason or "-", open items, tokens (total, with in / out in the cell title text), cost ("at API prices" in the column header text); a text badge "Needs you" on rows where `needsOwner` (not colour only); empty state "No Mason tickets" (EC-3, no error) and "No ticket needs you" for the filter; the skipped note "N skipped" with every key and reason as a list (AC-45); loading skeleton; `MasonErrorState` on error. Data only through `useMasonBoard`.
- Package / Type: client / ui
- Skills: frontend-architecture, next-best-practices, react-best-practices, react-testing-library
- Owned paths: `client/src/app/mason/page.tsx` (new), `client/src/app/mason/_components/MasonBoardView/` (new, all files), `client/messages/en/masonBoard.json` (new)
- Covers: AC-1, AC-2, AC-10 (visible refresh + 30 s via hook), AC-12 (state shown, not an empty list), AC-17, AC-45, NF-6, NF-7
- Depends-on: B1-T8, B1-T9
- Acceptance: tests (hooks mocked as in `CiRunsView.test.tsx`): 3 tickets -> 3 rows, "Needs you" badge text on the parked one and the one with open items; filter "Needs you" hides the idle ticket; zero tickets -> empty state text, no table; `skipped: [{key:'OLD-1', reason:'old-flow folder'}]` -> text "1 skipped" with `OLD-1` and the reason while the other tickets are still listed; a title `<img src=x onerror=alert(1)>` renders as text and no `img` exists; `MASON_HOME_MISSING` error -> error state, not the empty state; refresh button calls the hook's `refresh` once; table has `th` header cells; the whole client suite stays green - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/app/mason/_components/MasonBoardView && pnpm test`.
- Gotchas: a contract VALUE import needs a real browser check (client/INSIGHTS.md "extensionAlias" entry): after this task open `http://localhost:3000/mason` and confirm no 500 (the live check B1-T15 repeats it). `next dev` worker crash under memory pressure is not a code bug (client/INSIGHTS.md "Jest worker" entry). Cost is notional on a subscription (flow-engine INSIGHTS 2026-12-12): label it "at API prices", never "spent".

### B1-T11 Client: ticket page `/mason/tickets/[key]`
- Action: wrapped in `AppShell` like `CiRunsView`. NEW `client/src/app/mason/tickets/[key]/page.tsx` (thin: reads the `key` param like the existing dynamic pages, renders `<MasonTicketView ticketKey={key} />`), NEW `.../[key]/_components/MasonTicketView/` with children `StageTrail`, `ChildrenTable`, `OpenItemsList`, `TrapsList`, `NextStep`, each its own folder with `index.ts`, plus `masonTicket.json`. Content (AC-3): header (key, kind, route), stage list as an ordered list with the current stage marked by text and `aria-current="step"`, park reason (text) if any, children table (id, repo, title, status, PR number or "-", depends on), open items (id, kind, child, title, created at, files, choices, depth), "Decided, not handled yet" ids, tokens (input, output, cache read, cache write), traps (code, say, fix) and the next command in a `<code>` block with a text "Paid step" / "Free step" label and `next.why` (read only: no run button; a "Copy command" button using `navigator.clipboard` is allowed and changes no Mason state). 404 -> "Ticket not found" text (no retry); other errors -> `MasonErrorState`; link back to the board.
- Package / Type: client / ui
- Skills: frontend-architecture, next-best-practices, react-best-practices, react-testing-library
- Owned paths: `client/src/app/mason/tickets/[key]/page.tsx` (new), `client/src/app/mason/tickets/[key]/_components/MasonTicketView/` (new, all files and children), `client/messages/en/masonTicket.json` (new)
- Covers: AC-3, AC-10, AC-15 (not found, busy via error state), AC-17, NF-6, NF-7
- Depends-on: B1-T8, B1-T9
- Acceptance: a full `explain.v1` fixture renders every field named above (children, open items, decided-not-handled, tokens, traps, next with `paid` true and false labels); a trap and an item title `<img src=x onerror=alert(1)>` render as text with no `img` element; the current stage has `aria-current="step"` and its text; `next: null` shows the "no next step" text; 404 `ApiError` shows "Ticket not found"; `MASON_BUSY` shows the busy text via `MasonErrorState`; no button other than Refresh / Copy / Retry / back link exists (no approve, no run: `queryByRole('button', {name: /approve|run|reject/i})` is null) - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/mason/tickets/[key]/_components/MasonTicketView"`.
- Gotchas: Next 15 dynamic route `params` can be a Promise: copy the pattern of `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`. Keep each child under ~200 lines (frontend-architecture "Splitting"). Quote the shell argument in the displayed command as the CLI printed it; do not rebuild it.

### B1-T12 Client: inbox page `/mason/inbox`
- Action: NEW `client/src/app/mason/inbox/page.tsx` (thin), NEW `client/src/app/mason/inbox/_components/MasonInboxView/` (`MasonInboxView.tsx`, `index.ts`, `styles.ts`, test, `_components/InboxItemCard/`), NEW `client/messages/en/masonInbox.json`. The view is wrapped in `AppShell` like `CiRunsView`. List of all open items newest first (the server already sorts; the view does not re-sort): id, ticket (link to `/mason/tickets/<key>`), kind, title, files, choices as a plain text list, depth, created at; empty state "No open decisions"; refresh bar; `MasonErrorState` on error. No buttons that change state (AC-20 is B2).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/mason/inbox/page.tsx` (new), `client/src/app/mason/inbox/_components/MasonInboxView/` (new, all files), `client/messages/en/masonInbox.json` (new)
- Covers: AC-19, AC-10 (refresh), AC-17, NF-6, NF-7
- Depends-on: B1-T8, B1-T9
- Acceptance: two items of two tickets render in the given order with all fields and a working ticket link `href="/mason/tickets/ABC-1"`; empty list -> empty state; title `<img src=x onerror=alert(1)>` is text; items are list items inside a labelled list; no approve / reject button exists; error -> `MasonErrorState` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/app/mason/inbox`.
- Gotchas: same as B1-T10 (browser check for the first contract value import, plain-text rendering).

### B1-T13 Client: sidebar entry
- Action: In `client/src/vendor/ui/nav.ts` add a NEW section `{ section: "MASON", items: [{ key: "mason", label: "Mason", icon: <an icon name that already exists in src/vendor/ui/icons.tsx, e.g. "Cpu" or "Workflow">, href: "/mason" }] }` after `GLOBAL` (a new section keeps `nav.test.ts:12-16`, which pins the GLOBAL list, unchanged). Add `"mason": "Mason"` to `nav` in `client/messages/en/shell.json`. Add one test to a NEW file.
- Package / Type: client / ui
- Skills: frontend-architecture
- Owned paths: `client/src/vendor/ui/nav.ts`, `client/messages/en/shell.json`, `client/src/vendor/ui/nav-mason.test.ts` (new)
- Covers: AC-1 (entry point to the board), NF-7, NF-8
- Depends-on: -
- Acceptance: new test: NAV has a section `MASON` whose single item has `href '/mason'` and `shell.nav.mason === 'Mason'`; the existing `nav.test.ts` stays green unchanged - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/vendor/ui src/test/smoke.test.tsx`.
- Gotchas: `nav.ts` is app config and editable, the rest of `src/vendor/ui` is not (frontend-architecture checklist). Section titles are plain strings, item labels come from `shell.json` (client/INSIGHTS.md "Sidebar section titles" entry, 2026-12-18). The sidebar fills `:repoId` only for templates that contain it; `/mason` has none.

### B1-T14 Docs: API map and UI route map
- Action: `server/README.md` API map: add `GET /mason/board`, `GET /mason/tickets/:key`, `GET /mason/inbox`, the error codes table, the env vars `FLOW_ENGINE` (read once at server start; no setting) and `FLOW_HOME`, the CLI environment allowlist, and the sentence "read only; Mason is the single writer". `client/README.md` UI route map: `/mason`, `/mason/tickets/[key]`, `/mason/inbox`.
- Package / Type: server + client / docs
- Skills: -
- Owned paths: `server/README.md`, `client/README.md`
- Covers: (documentation of AC-1, AC-3, AC-9, AC-19)
- Depends-on: B1-T7, B1-T12
- Acceptance: each route appears once in its README: `cd /Users/voievodskyi/course/dev-digest && grep -c "/mason/board" server/README.md && grep -c "/mason/inbox" client/README.md`.
- Gotchas: only Markdown; no INSIGHTS.md edits here (the `engineering-insights` step runs at the end of the session, AGENTS.md "Session protocol").

### B1-T15 LIVE check (real CLI against `~/flow`, read-only)
- Action: No file is changed. Run and report: (1) flow-engine: build the baseline from the live checkout `/Users/voievodskyi/flow-engine` (main; read-only, NO checkout or branch switch there) and the new code from the worktree `/Users/voievodskyi/flow-engine-b1`; on the real home run `status` text with both (saved to the scratchpad): the text must be identical; then `status --json` and `inbox --json` parse with the contracts (`node -e` + the zod schemas or `JSON.parse`), `skipped` lists any old-flow folders with a reason, exit code 0; pick one ticket and compare `costUsd.toFixed(2)` with the `~$` figure of its text line. (2) DevDigest (the routes need the DB only for the request context, no setting is read: use the dev DB read-only, no migration): start `pnpm dev` with `FLOW_ENGINE` set to the worktree build's CLI (or unset for the default path once the branch is merged), `curl` the three routes: board `tickets` count equals the text `status` stdout line count exactly (text `status` never prints `skipped`); ticket JSON equals `explain KEY --json`; time the board call (NF-1: <= 3 s for the real ticket count) and the ticket call (<= 1 s). (3) Error states by hand: `FLOW_ENGINE=/nonexistent` -> 503 `MASON_NOT_INSTALLED` with the path; `FLOW_HOME=/nonexistent` -> 503 `MASON_HOME_MISSING`; `GET /mason/tickets/NOPE-1` -> 404. (4) Browser (Playwright MCP or manual): `/mason`, a ticket page, `/mason/inbox` render, no console errors, keyboard Tab reaches Refresh and the filter. (5) `git status` of `~/flow` shows nothing changed by these calls. The no-write check must not catch Mason's own tick: pause the tick during the check, or list only the files touched by the cockpit's calls.
- Package / Type: flow-engine + server + client / test (live)
- Skills: security
- Owned paths: - (report only)
- Covers: AC-1, AC-3, AC-9, AC-11, AC-12, AC-15, AC-19, AC-42, AC-43, AC-44, NF-1 (measured)
- Depends-on: B1-T2, B1-T7, B1-T10, B1-T11, B1-T12, B1-T13
- Acceptance: every numbered item above has a recorded result (command, output summary, PASS/FAIL); no write to `~/flow` caused by the cockpit (modification times of `~/flow/tickets/*` unchanged: `find ~/flow -newer <marker file> -type f | head` is empty, with Mason's own tick paused or its files excluded); no real secret in the report.
- Gotchas: only read commands (`status`, `inbox`, `explain`) may be run against the real home. `pnpm dev` restarts on every server edit and breaks live review runs (server/INSIGHTS.md:67). Use a private DB copy if a migration of another branch exists (server/INSIGHTS.md:28); B1 has no migration.

## B1 Parallel groups
Multi-agent: `[B1-T1, B1-T3, B1-T13]` -> `[B1-T2, B1-T4, B1-T6, B1-T8, B1-T9]` -> `[B1-T5, B1-T10, B1-T11, B1-T12]` -> `[B1-T7]` -> `[B1-T14]` -> `[B1-T15 live]`
(flow-engine tasks B1-T1 -> B1-T2 run in their own repo; DevDigest tasks do not wait for them because the JSON shape is fixed in this plan and tests use `MockMasonCli` and fake executables.)
Single-agent (topological): B1-T1, B1-T2, B1-T3, B1-T4, B1-T5, B1-T6, B1-T7, B1-T8, B1-T9, B1-T10, B1-T11, B1-T12, B1-T13, B1-T14, B1-T15.
Owned paths are disjoint inside every group (check: group 2 = flow-engine `cli.ts`/README/test; `platform/mason-errors.ts`+`redact-text.ts`; `modules/mason/{constants,helpers}.ts`; `client/src/lib/hooks/mason.ts`+`index.ts`+`providers.tsx`; `client/src/lib/mason.ts`+two shared components+`masonCommon.json`. Group 3 = `adapters/mason/*`+`mocks.ts`+`container.ts`+`config.ts`; three separate client page folders and their own messages files). B1-T3 and B1-T13 edit different client files (`platform.ts` contract vs `nav.ts` / `shell.json`). `modules/index.ts` is touched only by B1-T7; `container.ts` and `mocks.ts` only by B1-T5.

## B1 Testing strategy
- flow-engine: `cd /Users/voievodskyi/flow-engine-b1 && pnpm typecheck && pnpm test` (worktree, never the live checkout; new: `board-json`, `cli-board-json`; text-output golden tests; no network, no real `FLOW_HOME`, invented fixtures, a comment before every assertion).
- Server unit (no Docker): `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`. New: `mason-contract`, `mason-redact`, `mason-cli-adapter` (fake executables in a temp dir, skipped on win32), `mason-helpers`, `mason-service`, `mason-routes`.
- Server integration (Docker/Colima): command from Part A T5 (server/INSIGHTS.md:57). New: `mason-routes.it`.
- Sync: `server/test/vendor-shared-sync.test.ts` green after B1-T3 and again at the end (NF-8).
- Client: `cd client && pnpm typecheck && pnpm test` (final whole-suite run after B1-T12 / B1-T13). New: `lib/hooks/mason`, `lib/mason`, `mason-error-state`, `mason-refresh-bar`, `MasonBoardView`, `MasonTicketView`, `MasonInboxView`, `nav-mason`.
- Plain-text and secret rules (AC-17, AC-18, NF-4): the `<img onerror>` title test exists in the adapter-to-UI chain (service passes it unchanged, each view renders it as text); a fake `ghp_` token in stderr is searched in the adapter error, details and captured logs.
- Not planned: `e2e/` (manual browser check in B1-T15). `reviewer-core/` and `mcp-server/` are not touched in B1.

## B1 Risks & mitigations
1. `AC-44` reads "old flow" as skipped, but today `listTicketKeys()` silently hides folders without `state.json` (src/inbox/inbox.ts:14-22). B1-T1 lists KEY-shaped folders without `state.json` under `skipped` only in the JSON output; the text output is untouched. The live check shows how many such folders the real home has.
2. Resolved 2026-12-20 (owner decision D1, AC-6 / NF-5 changed in the spec): `server/src/platform/config.ts:1` loads `server/.env` through `dotenv/config`, so provider keys are in `process.env`, and flow-engine refuses builds when it sees `ANTHROPIC_API_KEY`. The CLI therefore gets an allowlisted env only (`PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TMPDIR`, `TERM`, `REPOS_ROOT`, `FLOW_*` except `FLOW_DRY_RUN`, plus `FLOW_HOME`), never `*_API_KEY`, `*_TOKEN`, `DATABASE_URL`. Residual risk: a future Mason read that needs another variable fails until it is added to `ENV_ALLOWLIST` in `adapters/mason/constants.ts` (one line, test updated on purpose).
3. `explain` exit 2 covers "no such ticket", an old-flow folder and an invalid record (src/cli.ts:639-642, 857-861). "No such ticket" AND an old-flow folder both print `no such ticket:` (src/cli.ts:639-642) -> 404. Only an invalid `state.json` (`InvalidRecordError`, src/cli.ts:857-861) is `MASON_CLI_ERROR` with the redacted tail, home shown as `~`. This is the literal AC-15 ("unknown ticket" -> 404, other non-zero -> `MASON_CLI_ERROR`).
4. Process-group kill uses `detached: true` and `process.kill(-pid)`: POSIX only. DevDigest is local-first on macOS; tests skip on win32. Windows CI typecheck is unaffected.
5. Inbox page makes one `explain` per ticket with open items (N+1 reads, 2 at a time, cached 10 s). With <= 50 tickets and `explain` reading files only this stays well under the 3 s of NF-1; the live check measures it.
6. Existing `nav.test.ts` pins the GLOBAL section (`nav.test.ts:12-16`): B1-T13 adds a separate `MASON` section instead, so no existing test changes (NF-8).
7. `costUsd` is notional on a subscription (flow-engine INSIGHTS 2026-12-12): the UI header says "at API prices".
8. Another branch may add a migration; B1 adds none (AC-7), so no clash.
9. The flow-engine branch is not pushed by any task (owner OK needed); B1-T15 uses the local checkout.
10. B2 will extend the `MasonCli` port and the runner allowlist; the B1 allowlist test (`approve` refused) must be changed by B2 on purpose.
11. The CLI path is read once at server start (AC-9): changing `FLOW_ENGINE` needs a server restart; the error page says so. No setting, so `PUT /settings` cannot change what the server runs.
12. The owner's live Mason (`/Users/voievodskyi/flow-engine`, main) must not be disturbed: B1-T1 / B1-T2 work only in the worktree `/Users/voievodskyi/flow-engine-b1`; B1-T15 reads the live checkout without any checkout or write.
13. One `MasonService` per plugin keeps the 10 s cache shared; a per-request service would silently turn the cache off (test in B1-T7).

## B1 Traceability (every B1 AC)
| AC | Tasks | Tests |
|---|---|---|
| AC-1 | B1-T3, B1-T7, B1-T8, B1-T10, B1-T13, B1-T15 | mason-service board returned; MasonBoardView rows; live board count |
| AC-2 | B1-T9, B1-T10 | `filterBoard` / `needsOwner`; filter "Needs you"; empty state |
| AC-3 | B1-T3, B1-T7, B1-T11, B1-T15 | mason-contract explain.v1; mason-service ticket; MasonTicketView renders every field |
| AC-4 | B1-T5, B1-T7 | adapter argv equals `['explain','ABC-1','--json']`, `approve` refused; service static checks (B1 half; write verbs B2) |
| AC-5 | B1-T3, B1-T5, B1-T6, B1-T7 | key regex table; adapter bad key -> 422 and fake CLI never called; route `/mason/tickets/abc` -> 422 |
| AC-6 | B1-T5 | env passed to fake CLI = allowlist subset + `FLOW_HOME`; `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `DATABASE_URL`, `FLOW_DRY_RUN` do not reach it |
| AC-7 | B1-T6, B1-T7 | TtlCache 10 s, never persisted (keys `board:` / `inbox:` / `explain:<KEY>:`); static check: no db, no table, no file writes |
| AC-8 | B1-T7 | route file has no write verbs; POST/PUT on `/mason/*` -> 404 |
| AC-9 | B1-T5, B1-T9, B1-T14, B1-T15 | `loadConfig` reads `FLOW_ENGINE` once, default path; directory / non-executable -> `MASON_NOT_INSTALLED`; error state shows the path; no setting exists |
| AC-10 | B1-T8, B1-T10, B1-T11, B1-T12 | hook interval 30 s (off in error state), one request in flight (`cancelRefetch: false`); refresh button calls `refresh`; no toast per poll |
| AC-11 | B1-T5, B1-T9, B1-T15 | missing / non-executable file -> `MASON_NOT_INSTALLED`; error state text |
| AC-12 | B1-T5, B1-T9, B1-T10, B1-T15 | missing home -> `MASON_HOME_MISSING`; board shows the state, not an empty list |
| AC-13 | B1-T5, B1-T9 | 300 ms test timeout -> `MASON_TIMEOUT`, grandchild dead; Retry button |
| AC-14 | B1-T3, B1-T4, B1-T5, B1-T7, B1-T9 | garbage JSON, `{}`, `explain.v2` -> `MASON_BAD_OUTPUT` / `MASON_UNSUPPORTED_SCHEMA`, excerpt <= 300 |
| AC-15 | B1-T4, B1-T5, B1-T9, B1-T11 | exit 2 `no such ticket` -> 404; exit 3 -> 409 `MASON_BUSY`; other -> `MASON_CLI_ERROR` tail <= 300 |
| AC-16 | B1-T5 | 5 MiB stdout -> `MASON_BAD_OUTPUT` |
| AC-17 | B1-T7, B1-T9, B1-T10, B1-T11, B1-T12 | `<img onerror>` stays text in service and every view |
| AC-18 | B1-T4, B1-T5, B1-T7 | fake token absent from errors, details, logs; `redactText(s, Infinity)` over every DTO string: `ghp_` token and `a@b.example` in a title and a trap `say` absent from the response |
| AC-19 | B1-T3, B1-T6, B1-T7, B1-T8, B1-T12, B1-T15 | `mergeInbox` newest first; inbox service; MasonInboxView; no buttons |
| AC-40 | B1-T5, B1-T7, B1-T9 | route error body carries only `cliPath` / `flowHome`; no env |
| AC-41 | B1-T5, B1-T7 | all tests use fake executables / `MockMasonCli`; no real CLI, home, network, keys |
| AC-42 | B1-T1, B1-T2, B1-T3, B1-T15 | `StatusJson` parse; `costUsd` equals `usageColumn` figure; text byte-identical |
| AC-43 | B1-T1, B1-T2, B1-T3, B1-T15 | `InboxJson` parse; text byte-identical |
| AC-44 | B1-T1, B1-T2, B1-T3, B1-T7, B1-T15 | broken + old-flow folder in `skipped`, others listed, exit 0 |
| AC-45 | B1-T7, B1-T10 | service passes `skipped`; "N skipped" note with keys and reasons |

AC covered: 25/25 (B1 set). NF-1 by B1-T7 cache + B1-T15 measure; NF-2 by B1-T5; NF-3 (read part) by B1-T5, B1-T6; NF-4 by B1-T4, B1-T5; NF-5 by B1-T5 (allowlist test); NF-6 by B1-T8..T12; NF-7 by B1-T9..T13; NF-8 by B1-T3, B1-T13 and the full suites.

## B1 Red-flags check
- DAG: every `Depends-on` points to an earlier group; B1-T1 -> B1-T2 in flow-engine; B1-T3 -> (B1-T4, B1-T6, B1-T8, B1-T9) -> (B1-T5, B1-T10, B1-T11, B1-T12) -> B1-T7 -> B1-T14 -> B1-T15; B1-T13 has no dependency. No cycles.
- Owned paths disjoint inside each parallel group (checked in "B1 Parallel groups"); no task edits a file of another task. `server/src/adapters/mocks.ts`, `container.ts` and `platform/config.ts` only in B1-T5; `modules/index.ts` only in B1-T7; `client/src/lib/hooks/index.ts` and `client/src/lib/providers.tsx` only in B1-T8. flow-engine tasks work only in the worktree `/Users/voievodskyi/flow-engine-b1`.
- Every B1 AC has at least one task and one named test (traceability above); every task has `Covers:`, exact paths, a runnable command and (where relevant) gotchas with locators.
- Do-not-touch respected: no migration (B1 has no schema change), no lock files, no `.env`, no `server/clones/`, no write under `~/flow` (live check is read-only); shared contract `mason.ts` is a NEW file in BOTH copies in one task with `vendor-shared-sync.test.ts` in acceptance; no existing contract is edited (`platform.ts` stays untouched, no `mason_cli_path`); `adapters.ts` untouched. The additive edit of `platform/config.ts` (env `FLOW_ENGINE`) is in B1-T5 only. flow-engine work never touches the live checkout `/Users/voievodskyi/flow-engine`. The CLI env is an allowlist (no key or token variable).
- No new dependency: `node:child_process`, `node:fs`, `node:os`, `node:path`, existing `zod`, `fastify`, `drizzle-orm`; flow-engine uses its existing `zod`.
- Scope: no action route, no write verb in the allowlist, no `mason_writes_enabled`, no MCP change, no auto-sync (all B2).

## B1 Open questions
None blocking. Non-blocking, for the owner (defaults chosen in the plan):
1. Resolved 2026-12-20 (owner D1 and D2): the CLI gets an allowlisted env (AC-6, NF-5) and its path comes from env `FLOW_ENGINE` only (AC-9); no open question left. (Risk B1-2.)
2. Sidebar: new `MASON` section (default, keeps `nav.test.ts` unchanged) or move the entry into `GLOBAL` (needs a one-line change of `nav.test.ts`).
3. Old-flow folders listed under `skipped` in `status --json` (default, per AC-44) - confirm after seeing the live count.
4. Push of `feat/status-inbox-json` and the DevDigest branch: after the owner's OK only.
