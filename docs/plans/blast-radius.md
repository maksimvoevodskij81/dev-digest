# Blast Radius - Development Plan

## Overview
The PR Overview tab gets a **Blast radius** block, and the `devdigest-mcp` tool `get_blast_radius`
stops being a stub. Both read the same new route `GET /pulls/:id/blast`. The route makes one call to the
existing facade `repoIntel.getBlastRadius(repoId, changedFiles)`, reads the index state, and maps the flat
facade result into the `BlastRadius` contract (callers grouped per changed symbol). No LLM call, no re-parsing.
Source of truth: `docs/lab4/hw4-blast-radius.md` (P1 all, P2 all, P3 only: crons separate from endpoints,
symbols sorted by rank, Resync button next to the incomplete-index note, labels from `client/messages/en/blast.json`).
Out of scope: Graph view, Prior PRs, collapsible tree.

### Verified building blocks (HEAD of `lab/l04-mcp`)
| Item | Locator | Note |
|---|---|---|
| Facade `getBlastRadius` | `server/src/modules/repo-intel/service.ts:220-304` | Never throws. Persistent path first (`:223-226`), else ripgrep fallback tagged `degraded: true, reason: 'no_data'` (`:297-303`) |
| Persistent path | `server/src/modules/repo-intel/service.ts:315-391` | Used only when index status is `full` or `partial` (`:320`); returns `degraded: false` even for `partial` (`:338`, `:389`) |
| **Declaring file NOT excluded on persistent path** | `server/src/modules/repo-intel/service.ts:342-371`, `server/src/modules/repo-intel/repository.ts:503-531` | Only the ripgrep path skips it (`service.ts:273`). The mapper must drop it (R6) |
| **Caller cap is global, not per symbol** | `server/src/modules/repo-intel/service.ts:386` | `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` after a rank sort (`:372`) |
| `factsByFile` only on persistent path | `server/src/modules/repo-intel/types.ts:80-86`, `service.ts:376-382` | Per caller file `{ endpoints, crons }` |
| `BlastResult` / `BlastCallerRow` / `DegradedReason` | `server/src/modules/repo-intel/types.ts:28-33,59-89` | Callers flat with `viaSymbol`, `line`, `rank` |
| `IndexState` | `server/src/modules/repo-intel/types.ts:44-52`; `getIndexState` `service.ts:189` | `status`, `lastIndexedSha`, `degradedReason` |
| Limits | `server/src/modules/repo-intel/constants.ts` (`MAX_CALLERS_PER_SYMBOL = 20`, `BFS_DEPTH = 2`) | Import, never copy |
| `container.repoIntel` getter (+ `ContainerOverrides.repoIntel`) | `server/src/platform/container.ts:53,133-136` | Tests inject a mock |
| `container.reviewRepo` | `server/src/platform/container.ts:118-119` | `getPull(ws, prId)` `:31` (workspace scoped), `getRepo(repoId)` `:35`, `getPrFiles(prId)` `:39` in `server/src/modules/reviews/repository.ts` |
| Pull row `repoId`, `headSha`; repo row `fullName` | `server/src/db/schema/pulls.ts:12,20`, `server/src/db/schema/repos.ts:14` | |
| Contract `BlastRadius` | `server/src/vendor/shared/contracts/brief.ts:16-44` (identical client copy) | No degraded/reason/stats fields -> additive new file (T1) |
| Sync guard | `server/test/vendor-shared-sync.test.ts:16-48` | New files must exist in both copies, byte-identical |
| Subpath contract import precedent | `server/src/modules/smart-diff/routes.ts:3`, `server/src/modules/agents/service.ts:11` | `@devdigest/shared/contracts/<x>.js` |
| Service/route/test templates | `server/src/modules/smart-diff/{service,routes}.ts`, `server/test/smart-diff-{service,routes}.test.ts` | Injectable repo, `buildApp` 422 smoke |
| Logger passed into service | `server/src/modules/intent/routes.ts:22`, logger subset `server/src/modules/intent/references.ts:12` | `req.log` |
| Module registry | `server/src/modules/index.ts:1-39` | |
| Endpoint extraction regex | `server/src/adapters/codeindex/extract.ts:182-195` | Path literal must be on the same line as `app.get(` -> multi-line route files (e.g. `smart-diff/routes.ts`) have NO endpoint facts |
| Overview tab mount | `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:137` | `<OverviewTab prBody prId />` - no page change needed |
| `OverviewTab` | `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx:1-25` | IntentCard then Description |
| Card template + test | `.../OverviewTab/_components/IntentCard/IntentCard.tsx`, `IntentCard.test.tsx` | Skeleton / error / stale-error pattern |
| `useResyncRepoIntel(repoId)` | `client/src/lib/hooks/repo-intel.ts:43-52` | Already exists - reuse |
| Hook template + test | `client/src/lib/hooks/intent.ts`, `client/src/lib/hooks/intent.test.tsx` | |
| `githubBlobUrl(repoFullName, sha, file, startLine)` | `client/src/lib/github-urls.ts:30-42` | |
| `blast.json` keys | `client/messages/en/blast.json` | `stat.*`, `view.*`, `callerCount`, `noDownstream`, `graph.*` |
| UI primitives | `client/src/vendor/ui/primitives/{Chip,MonoLink,SectionLabel,Skeleton,Button}.tsx` | Do not fork |
| MCP stub | `mcp-server/src/tools/get-blast-radius.ts:10-33` | Keep name, description, schema, annotations |
| MCP helpers | `mcp-server/src/resolve.ts:44-48` (`resolvePull`), `mcp-server/src/api.ts:13-35` (404 -> `ToolError`), `mcp-server/src/format.ts` (compact formatters) | |

## Requirements
- **R1 (P1)** Overview tab shows a **Blast radius** block (after the Intent card, before Description).
- **R2 (P1)** A summary row at the top: number of changed symbols, callers, endpoints, crons.
- **R3 (P1)** Under each changed symbol: its callers as `file:line` (with the caller name), then the endpoints
  that depend on it. **P3:** crons in a separate row, not mixed with endpoints.
- **R4 (P1)** On the demo test PR the block shows at least 2 real callers and at least 1 HTTP endpoint.
- **R5 (P1)** Clicking `file:line` opens exactly that line on GitHub (new tab), pinned to the commit the line
  number comes from.
- **R6 (P1, P2)** No callers -> clear text (`noDownstream`), not an empty box. Incomplete index -> a separate note
  with the reason. The declaring file never appears in its own symbol's callers.
- **R7 (P1, P2)** `get_blast_radius` in `devdigest-mcp` calls `GET /pulls/:id/blast` and returns the same map
  (same symbols, callers, endpoints, crons, counts, degraded state). Short "when to call" description, described
  args, compact answer, useful error for unknown PR, `readOnlyHint: true`.
- **R8 (P2)** Route response is validated by the contract (Fastify response schema).
- **R9 (P2)** The flat `callers` -> grouped `downstream` mapping is a pure function with unit tests.
- **R10 (P2)** No LLM call in the flow; the route only reads the existing index (one facade call, plus index state).
  A log line shows the read: index status, indexed sha, counts.
- **R11 (P2)** Limits come from `server/src/modules/repo-intel/constants.ts`; the UI shows the server value, nothing hard-coded.
- **R12 (P2)** `degraded` and `reason` reach the UI.
- **R13 (P3)** Symbols sorted by rank (highest caller rank first).
- **R14 (P3)** A Resync button next to the incomplete-index note calls `POST /repos/:id/resync`.
- **R15 (P3)** All UI text comes from `client/messages/en/blast.json`.
- **R16 (P1 demo)** A demo test PR + resync step, and the scenario file `docs/demos/lab-l04-mcp.md`.

## Affected modules & contracts
- **shared contracts (both copies, new file):** `server/src/vendor/shared/contracts/blast.ts`,
  `client/src/vendor/shared/contracts/blast.ts`. Not exported from the barrel `index.ts` (no edit of existing
  files); import via subpath `@devdigest/shared/contracts/blast.js`.
- **server:** new `server/src/modules/blast/{helpers,service,routes}.ts`; `server/src/modules/index.ts`;
  `server/README.md` (module diagram). Tests in `server/test/blast-*.test.ts`.
- **client:** new `client/src/lib/hooks/blast.ts` (+ test), `client/src/lib/hooks/index.ts`;
  new `.../OverviewTab/_components/BlastCard/`; `.../OverviewTab/OverviewTab.tsx`; `client/messages/en/blast.json`.
- **mcp-server:** `src/tools/get-blast-radius.ts`, `src/types.ts`, `src/format.ts`, new `test/blast-format.test.ts`, `README.md`.
- **docs:** new `docs/demos/lab-l04-mcp.md`.
- No DB schema change, no migration, no reviewer-core change, no change to `modules/repo-intel/`.

### New contract (T1) - exact shape
```ts
// contracts/blast.ts (identical in server/ and client/)
import { z } from 'zod';
import { BlastRadius } from './brief.js';

export const BlastDegradedReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']);
export const BlastStats = z.object({
  symbols: z.number().int().nonnegative(),
  callers: z.number().int().nonnegative(),
  endpoints: z.number().int().nonnegative(),
  crons: z.number().int().nonnegative(),
});
/** GET /pulls/:id/blast. BlastRadius + additive fields; downstream is sorted by rank (highest first). */
export const BlastRadiusResponse = BlastRadius.extend({
  stats: BlastStats,
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(),
  repo_id: z.string(),
  repo_full_name: z.string(),
  /** Commit the caller line numbers belong to: the index sha, else the PR head sha. */
  commit_sha: z.string(),
  /** From repo-intel constants (MAX_CALLERS_PER_SYMBOL). */
  max_callers_per_symbol: z.number().int().positive(),
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;
```
Why `commit_sha` = index sha: callers are NOT in the PR diff, and their line numbers come from the index at
`lastIndexedSha`. Linking at that sha keeps `#L<line>` correct even when the PR head moved.

## Architecture
```mermaid
flowchart LR
  UI["BlastCard (Overview tab)"] -->|useBlastRadius| H["GET /pulls/:id/blast"]
  MCP["devdigest-mcp get_blast_radius"] -->|api()| H
  H --> S["BlastService.get"]
  S -->|getPull / getPrFiles / getRepo| RR[("reviewRepo")]
  S -->|"getBlastRadius (1 call)"| RI["repoIntel facade"]
  S -->|getIndexState| RI
  RI --> IDX[("persisted index: symbols, references, file_rank, file_facts")]
  S --> M["helpers.buildBlastResponse (pure)"]
  M --> H
```
Layers: `routes.ts` (delivery: params + response schema + `getContext` + one service call) -> `service.ts`
(application: orchestration, NotFoundError, log line) -> `helpers.ts` (domain: pure mapping) . Data via
`container.reviewRepo` and `container.repoIntel` (ports/getters). No `container.db` in routes, no adapters import.

Mapping rules (`buildBlastResponse`, T2):
1. Drop callers whose `file` equals a declaring file of `viaSymbol` (from `changedSymbols`).
2. Group by `viaSymbol` -> `DownstreamImpact { symbol, callers[{ name: symbol, file, line }] }`; within a group sort by
   `rank` desc, dedupe by `(file, name)` keeping the first (highest rank, then lowest line), cap at `MAX_CALLERS_PER_SYMBOL`.
3. `endpoints_affected` / `crons_affected` = sorted unique union of `factsByFile[caller.file]` over the group's kept
   callers (empty when `factsByFile` is absent).
4. Only symbols with >= 1 caller enter `downstream`; sort groups by max caller rank desc, then caller count desc, then name.
5. `changed_symbols` = facade `changedSymbols` mapped `{ name, file, kind }`.
6. `stats`: symbols = `changed_symbols.length`; callers = sum of group callers; endpoints / crons = size of the union over groups.
7. `summary` = `"<symbols> symbols changed, <callers> callers, <endpoints> endpoints, <crons> crons"` (+ `" (index: <reason>)"` when degraded). No model.
8. Degraded (`resolveDegraded(blast, state)`): facade `degraded` -> `true`, reason = `state.degradedReason` if set,
   else `index_failed` when `state.status === 'failed'`, else facade `reason ?? 'no_data'`. Facade not degraded but
   `state.status === 'partial'` -> `true, 'index_partial'`. Otherwise `false, null`.
9. `commit_sha` = `state.lastIndexedSha || pull.headSha`.

## Tasks

### T0 Fix the blast facade: per-symbol cap + exclude the declaring file (added by main session, user decision 2026-12-08)
- Action: In `RepoIntelService.tryPersistentBlast` (`server/src/modules/repo-intel/service.ts:316-391`):
  (1) drop a caller row when `c.fromPath` is a file that declares `c.toSymbol` among the changed symbols (the ripgrep fallback
  already does this at `:273`; the persistent path does not); (2) replace the global `callers.slice(0, MAX_CALLERS_PER_SYMBOL)`
  with a cap of `MAX_CALLERS_PER_SYMBOL` callers per `viaSymbol`, keeping the highest-rank callers (list is already sorted by rank).
  Do not change the facade's return type or the fallback path. Update the facade doc comment.
- Package / Type: server / backend (domain facade)
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/repo-intel/service.ts`, `server/test/repo-intel-blast-persistent.test.ts` (new)
- Depends-on: -
- Acceptance: new unit test with a fake repository (pattern: `server/test/repo-intel-facade-degraded.test.ts`) named
  `persistent blast drops callers in the declaring file` and `persistent blast caps callers per symbol, not globally`
  (two symbols, 25 + 3 callers -> 20 + 3); existing repo-intel tests still pass - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/repo-intel`
- Gotchas: the T2 mapper keeps its own declaring-file filter and per-symbol cap as a second line of defence (cheap, keeps T2 testable alone).

### T1 Shared contract `BlastRadiusResponse` (both copies)
- Action: Create the new contract file with the exact shape above, identical in both copies. Add a small test that
  `BlastRadiusResponse.parse` accepts a full sample and rejects a sample with `reason: 'bogus'` and one missing `stats`.
- Package / Type: server + client / backend (contract)
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/blast.ts` (new), `client/src/vendor/shared/contracts/blast.ts` (new),
  `server/test/blast-contract.test.ts` (new)
- Depends-on: -
- Acceptance: both files byte-identical; sync test and contract test pass; both packages typecheck - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/vendor-shared-sync.test.ts test/blast-contract.test.ts && cd ../client && pnpm typecheck`
- Gotchas: never edit existing `brief.ts` or `index.ts` (AGENTS.md). Use `./brief.js` ESM specifier. The client only
  needs TYPE imports of this file (`import type`); a VALUE import in client would need the webpack `.js` alias
  (client/INSIGHTS.md "Can't resolve './knowledge.js'").

### T2 Server pure mapper `buildBlastResponse` + `resolveDegraded`
- Action: Create `server/src/modules/blast/helpers.ts` with pure functions implementing mapping rules 1-9
  (signature suggestion: `buildBlastResponse(input: { blast: BlastResult; state: Pick<IndexState,'status'|'lastIndexedSha'|'degradedReason'>; repoId: string; repoFullName: string; headSha: string }): BlastRadiusResponse`,
  `resolveDegraded(blast, state): { degraded: boolean; reason: BlastDegradedReason | null }`). Import
  `MAX_CALLERS_PER_SYMBOL` from `../repo-intel/constants.js` and types from `../repo-intel/types.js`. Unit tests, one `it` per rule.
- Package / Type: server / backend (domain)
- Skills: onion-architecture, typescript-expert, zod
- Owned paths: `server/src/modules/blast/helpers.ts` (new), `server/test/blast-helpers.test.ts` (new)
- Depends-on: T1
- Acceptance: tests named and passing:
  `groups flat callers by viaSymbol`, `drops callers in the declaring file`, `caps callers per symbol at MAX_CALLERS_PER_SYMBOL`
  (fixture with 25 callers -> 20), `dedupes same file+caller`, `attributes endpoints and crons from factsByFile per group`,
  `keeps crons separate from endpoints`, `sorts downstream by max caller rank`, `omits symbols without callers but counts them in stats.symbols`,
  `builds a numeric summary string`, `passes facade degraded+reason through`, `marks partial index as index_partial`,
  `uses index sha for commit_sha, falls back to head sha`, and every result passes `BlastRadiusResponse.parse` -
  verify with `cd server && pnpm typecheck && pnpm exec vitest run test/blast-helpers.test.ts`
- Gotchas: no Fastify / Drizzle / Container imports (onion ring 1). Imports end in `.js`. Persistent facade path does
  NOT exclude the declaring file (`repo-intel/service.ts:342-371`) - rule 1 is real, not defensive.

### T3 Server `BlastService` + route `GET /pulls/:id/blast` + registration
- Action:
  - `service.ts`: `class BlastService { constructor(container: Container, repo?: ReviewRepository) }`, method
    `get(workspaceId, prId, log?)`: `getPull` (throw `NotFoundError('Pull request not found')`), then `getPrFiles` + `getRepo`,
    then `Promise.all([container.repoIntel.getBlastRadius(pull.repoId, paths), container.repoIntel.getIndexState(pull.repoId)])`,
    then `buildBlastResponse`. Log once:
    `log?.info({ prId, repoId, files, indexStatus, indexedSha, degraded, reason, callers }, 'blast: read persisted index (no parse, no LLM)')`
    (logger type = the pino subset pattern of `intent/references.ts:12`, declared locally).
  - `routes.ts`: `GET /pulls/:id/blast`, `schema: { params: IdParams, response: { 200: BlastRadiusResponse } }`,
    `getContext` + `service.get(workspaceId, id, req.log)`. Mirror `smart-diff/routes.ts`.
  - Register `blast` in `server/src/modules/index.ts`; add a `blast` node (`/pulls/:id/blast`) to the module diagram in `server/README.md` (~line 68-78).
  - Tests: service with mocked `reviewRepo` and `ContainerOverrides`-style container object (`repoIntel` mock, `llm`/`github` spies);
    route smoke with `buildApp`.
- Package / Type: server / backend
- Skills: onion-architecture, fastify-best-practices, zod, typescript-expert
- Owned paths: `server/src/modules/blast/service.ts` (new), `server/src/modules/blast/routes.ts` (new),
  `server/src/modules/index.ts`, `server/README.md`, `server/test/blast-service.test.ts` (new), `server/test/blast-routes.test.ts` (new)
- Depends-on: T2
- Acceptance: tests `throws NotFoundError for an unknown PR`, `calls getBlastRadius exactly once with the PR file paths`,
  `never calls llm or github`, `logs the index read with status and sha`, `returns a degraded response when the facade is degraded`;
  route test `GET /pulls/not-a-uuid/blast -> 422 validation_error`. Full unit suite green -
  verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`.
  Live check (API running, PR page opened once): `curl -s localhost:3001/pulls/<prId>/blast | jq '.stats,.degraded,.reason'`.
- Gotchas: `pr_files` is empty for freshly polled PRs until `GET /pulls/:id` runs (server/INSIGHTS.md 2026-12-02,
  `reviews/diff-loader.ts:30`) - then the blast is empty; documented in Risks, not fixed here. Do not use `container.db`
  in routes (onion checklist). Facade never throws - do not wrap it in try/catch that hides bugs in our own code.

### T4 Client hook `useBlastRadius`
- Action: `client/src/lib/hooks/blast.ts`: `blastKeys.detail(prId) = ["blast", prId]`,
  `useBlastRadius(prId)` -> `api.get<BlastRadiusResponse>(\`/pulls/${prId}/blast\`)`, `enabled: !!prId`, `retry: false`.
  Export from `hooks/index.ts`. Test following `intent.test.tsx`.
- Package / Type: client / ui (data)
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/lib/hooks/blast.ts` (new), `client/src/lib/hooks/blast.test.tsx` (new), `client/src/lib/hooks/index.ts`
- Depends-on: T1
- Acceptance: tests `fetches /pulls/:id/blast`, `is disabled without prId` pass - verify with
  `cd client && pnpm typecheck && pnpm exec vitest run src/lib/hooks/blast.test.tsx`
- Gotchas: `import type { BlastRadiusResponse } from "@devdigest/shared/contracts/blast.js"` (type-only, see T1).

### T5 Client `BlastCard` on the Overview tab
- Action:
  - Add keys to `client/messages/en/blast.json` (keep all existing keys unchanged): `title`, `loading`, `error`,
    `staleError`, `endpointsLabel`, `cronsLabel`, `callerAt` (aria: "Open {file} line {line} on GitHub"),
    `limitNote` ("Up to {max} callers per symbol"), `degraded.title` ("Index incomplete"),
    `reason.flag_off|index_failed|index_partial|repo_too_large|no_data`, `resync`, `resyncing`, `resyncStarted`, `resyncFailed`.
  - `OverviewTab/_components/BlastCard/`: `BlastCard.tsx` (wiring + states), `index.ts`, `styles.ts`, `helpers.ts`
    (pure: `callerHref(data, caller)` via `githubBlobUrl(data.repo_full_name, data.commit_sha, file, line)`,
    `callerLabel(caller)` -> `file:line`), `BlastCard.test.tsx`, `helpers.test.ts`.
    Sub-component `_components/SymbolImpact/` (one symbol: name, `callerCount`, caller links, endpoint chips row,
    cron chips row) if `BlastCard.tsx` passes ~200 lines.
  - States in order: loading skeleton -> error alert (keep stale data + `staleError`, client/INSIGHTS.md) ->
    degraded note (`role="status"`, title + `reason.<reason>` + Resync `Button` using `useResyncRepoIntel(data.repo_id)`;
    on success show `resyncStarted` and invalidate `blastKeys.detail(prId)`) -> summary row from `data.stats`
    (`stat.symbols/callers/endpoints/crons`) -> `noDownstream` with `count = stats.symbols` when `downstream` is empty ->
    list in server order (already rank-sorted). `limitNote` uses `data.max_callers_per_symbol`.
    Links: `<a href target="_blank" rel="noopener noreferrer">` (or `MonoLink` if it supports it).
  - Mount `<BlastCard prId={prId} />` in `OverviewTab.tsx` after `IntentCard`, guarded by `prId`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library, next-best-practices
- Owned paths: `client/messages/en/blast.json`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/BlastCard/` (new folder, all files inside)
- Depends-on: T4
- Acceptance: component tests (hooks mocked like `IntentCard.test.tsx`):
  `renders the summary counts`, `renders callers as file:line links to the GitHub line at commit_sha`
  (asserts `href === https://github.com/o/r/blob/<sha>/src/a.ts#L12`, `target="_blank"`),
  `renders endpoints and crons in separate rows`, `shows noDownstream when there are no callers`,
  `shows the incomplete-index note with the reason and a Resync button that calls mutate`,
  `does not show the note when not degraded`, `shows the limit from max_callers_per_symbol`;
  helper tests for `callerHref`/`callerLabel`. No string literal rendered outside messages (review checklist).
  Verify with `cd client && pnpm typecheck && pnpm test`. Manual: open `/repos/<repoId>/pulls/<n>` in `pnpm dev`, block renders without console errors.
- Gotchas: no `fetch`/`api` in the component; kit `--success` does not exist, use `var(--ok)` (client/INSIGHTS.md);
  `fireEvent`, not user-event; check `isError` even when `data` exists (client/INSIGHTS.md IntentCard entry).

### T6 MCP `get_blast_radius` calls the route
- Action:
  - `src/types.ts`: add a `BlastRadius` slice interface (fields of `BlastRadiusResponse` the tool uses).
  - `src/format.ts`: pure `compactBlast(b)` -> `{ summary, stats, degraded, reason, symbols: [{ symbol, callers: ["file:line (name)"], endpoints, crons }], no_callers: [names of changed symbols without callers], limit: max_callers_per_symbol }`.
    Same order and same numbers as the route (no re-sorting, no re-counting).
  - `src/tools/get-blast-radius.ts`: keep name, title, description, `inputSchema`, `annotations: { readOnlyHint: true, openWorldHint: false }`;
    body = `resolvePull` (unknown repo/PR already raise a `ToolError` that lists valid values) -> `api<BlastRadius>(\`/pulls/${pull.id}/blast\`)`
    -> `{ pr: "<full_name>#<n>", ...compactBlast(b) }`. When `degraded`, add `next: "Index incomplete (<reason>). Ask the user to click Resync on the PR Overview, or POST /repos/<repo_id>/resync."`.
    Remove the "Honest stub" comment.
  - `README.md`: tools table row for `get_blast_radius` -> implemented via `GET /pulls/:id/blast`.
- Package / Type: mcp-server / backend
- Skills: typescript-expert, zod
- Owned paths: `mcp-server/src/tools/get-blast-radius.ts`, `mcp-server/src/types.ts`, `mcp-server/src/format.ts`,
  `mcp-server/test/blast-format.test.ts` (new), `mcp-server/README.md`
- Depends-on: T1 (field names only; no runtime dependency until the live check)
- Acceptance: tests `compactBlast keeps route order and counts`, `formats callers as file:line (name)`,
  `lists changed symbols without callers`, `passes degraded and reason through` - verify with
  `cd mcp-server && pnpm typecheck && pnpm test`. Live (after T3, API running):
  `cd mcp-server && pnpm call get_blast_radius '{"repo":"maksimvoevodskij81/dev-digest","pr_number":<n>}'` returns the same
  `stats` as `curl localhost:3001/pulls/<prId>/blast | jq .stats`; `pr_number: 9999` returns the "Known PRs" error.
- Gotchas: stdout is the protocol channel - log only with `console.error` (mcp-server/AGENTS.md); never forward raw API
  error bodies (mcp-server/INSIGHTS.md, `src/api.ts:31`). No business logic here.

### T7 Demo test PR + resync (main session, no product code merged)
- Action (main session; implementers do not commit):
  1. Resync the index on `main` HEAD first: `curl -X POST localhost:3001/repos/<repoId>/resync`, then poll
     `curl localhost:3001/repos/<repoId>/index-state` until `status: "full"` and `lastIndexedSha` = current `origin/main` sha
     (today the index is at an old sha from 2026-11-22).
  2. From `main`, branch `demo/l04-blast-test`. Make a small behaviour-neutral change inside the body of
     **`rowsToSettings`** in `server/src/modules/settings/helpers.ts:10` (e.g. extract a local const, add a doc comment line
     inside the function). Push to the fork, open a PR (title e.g. "settings: tidy rowsToSettings"), mark it "do not merge".
  3. In DevDigest: poll the repo, open the PR page once (backfills `pr_files`), then
     `curl localhost:3001/pulls/<prId>/blast | jq '.downstream[] | {symbol, callers: (.callers|length), endpoints_affected}'`.
- Why this helper (checked by imports + the endpoint regex, `extract.ts:186`): `rowsToSettings` is imported by
  `server/src/modules/settings/routes.ts:13` (has single-line `app.get('...')`/`app.put('...')` routes, 3 matches) and
  `server/src/modules/settings/feature-models.ts:10` -> 2 callers + endpoints.
  The spec's suggestions do NOT meet R4: `reviews/helpers.ts` callers are `findings.ts`, `run-executor.ts`, `service.ts`
  (no route literals -> 0 endpoints); `client/.../diff-viewer/helpers.ts` `parsePatch` callers are `FileCard.tsx` + one test (client, no endpoints).
  Fallback if the index does not resolve the references: `deriveReviewStatus` in `server/src/modules/pulls/status.ts:40`
  (callers `pulls/routes.ts` with 2 route literals + `test/pulls-status.test.ts`).
- Package / Type: e2e (manual) / test
- Skills: -
- Owned paths: none in `main`/`lab/l04-mcp` (throwaway branch `demo/l04-blast-test` only)
- Depends-on: T3, T5, T6
- Acceptance: the `jq` output shows the symbol `rowsToSettings` with `callers >= 2` and `endpoints_affected` non-empty;
  the UI block shows the same numbers. Record repoId, prId, PR number and the curl output for T8.
- Gotchas: caller lines refer to the index sha, so resync BEFORE opening the PR, not after. Do not merge this PR.

### T8 Demo scenario `docs/demos/lab-l04-mcp.md`
- Action: Write the scenario in the format of `docs/demos/lab-l03-subagents.md` (header, common setup with repo id,
  PR id/number/URL from T7, `## Video N` sections with numbered steps, `Caption:` lines, `**Preconditions:**`,
  `**Changes data:**`). Video 1 (required, 1-3 min) follows the spec's "Як перевірити" in order:
  (1) Overview -> Blast radius summary; (2) callers `file:line` + endpoints under the symbol; (3) open 1-2 callers in the
  editor/GitHub to show they USE `rowsToSettings` (not its dependencies); (4) click `file:line` -> GitHub line;
  (5) no-callers state (a PR that changes only docs/a file with no imported symbols, e.g. PR #8 `server/README.md` files, or any PR
  whose `downstream` is empty - pick one and verify with curl) and the incomplete-index state (how to produce it: e.g.
  `REPO_INTEL_ENABLED=false` restart -> `no_data`/`flag_off`, or a repo whose index-state is `partial`; mark the step
  **(changes config)** and the restore step); (6) Claude Code: "show the blast radius of PR #<n> in maksimvoevodskij81/dev-digest"
  -> `get_blast_radius` answer matches the block; (7) one sentence: why no model and no re-parse (reads the persisted index built at clone time; deterministic, free, instant).
  Video 2 (optional): Resync button on the degraded note.
- Package / Type: docs / docs
- Skills: mermaid-diagram (not needed unless a diagram is added)
- Owned paths: `docs/demos/lab-l04-mcp.md` (new)
- Depends-on: T7
- Acceptance: file exists; contains every one of the 7 "Як перевірити" steps in order, real ids (no `<placeholder>` left),
  and the exact way to reach the degraded state and to restore it - verify with
  `grep -c "Caption:" docs/demos/lab-l04-mcp.md` (>= 7) and `grep -n "<" docs/demos/lab-l04-mcp.md` shows no unfilled placeholders.
- Gotchas: check the config flag name in `server/src/platform/config.ts` before writing the degraded step (`repoIntelEnabled`, `repo-intel/service.ts:223`).

## Parallel groups
[T0, T1] -> [T2, T4, T6] -> [T3, T5] -> [T7] -> [T8]

T0 owns only `repo-intel/service.ts` + its new test, disjoint from T1.
Owned paths inside each group are disjoint: T2 (`server/src/modules/blast/helpers.ts`, `server/test/blast-helpers.test.ts`),
T4 (`client/src/lib/hooks/*blast*`, `hooks/index.ts`), T6 (`mcp-server/**` listed files); T3 (`server/src/modules/blast/{service,routes}.ts`,
`modules/index.ts`, `server/README.md`, `server/test/blast-{service,routes}.test.ts`), T5 (`client/messages/en/blast.json`, `OverviewTab.tsx`, `BlastCard/`).

## Testing strategy
- **server:** new `test/blast-contract.test.ts` (T1), `test/blast-helpers.test.ts` (T2, the main P2 mapping test),
  `test/blast-service.test.ts` + `test/blast-routes.test.ts` (T3). No `*.it.test.ts` needed (no new SQL).
  `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` (includes `vendor-shared-sync.test.ts`).
- **client:** `src/lib/hooks/blast.test.tsx` (T4), `BlastCard.test.tsx` + `helpers.test.ts` (T5). `cd client && pnpm typecheck && pnpm test`.
- **mcp-server:** `test/blast-format.test.ts` (T6). `cd mcp-server && pnpm typecheck && pnpm test`.
- **live / demo:** T3 curl, T6 `pnpm call`, T7 jq check; the UI block and the MCP answer show the same `stats`.
- reviewer-core, e2e: untouched.

## Risks & mitigations
- **Global caller cap in the facade** (`repo-intel/service.ts:386`): with many changed symbols, the total is 20, not 20 per symbol.
  Fixed in T0 (user decision 2026-12-08); the mapper also caps per symbol.
- **`BFS_DEPTH` is not used by the blast facade** (only direct callers are returned). We only display what the facade gives; the UI
  shows `max_callers_per_symbol`, not a depth number.
- **Partial index reports `degraded: false`** in the facade (`:338`, `:389`) - mitigated by `resolveDegraded` using `getIndexState`.
- **Ripgrep fallback reads the clone** (`repo-intel/service.ts:236-295`) when the flag is off or no index exists: that is reading/parsing,
  not the persisted index. In the main demo the index is `full`, so the persistent path runs; the log line records `indexStatus` so the
  video can show it. Changing the fallback is out of scope.
- **Empty `pr_files`** for freshly polled PRs (server/INSIGHTS.md) gives an empty blast via MCP if the PR page was never opened.
  Mitigation: demo precondition "open the PR page once"; possible follow-up: MCP calls `GET /pulls/:id` first.
- **Stale index lines**: caller lines come from `lastIndexedSha`; links use that sha (`commit_sha`), and T7 resyncs before the demo.
- **Endpoint regex misses multi-line route declarations** (`extract.ts:186`), so many routes files (e.g. `smart-diff/routes.ts`) have no
  endpoint facts. That is why T7 picks `rowsToSettings` (single-line routes in `settings/routes.ts`).
- **Spec suggestions for the test PR do not give an endpoint** (see T7) - documented, alternative chosen.

## Red-flags check
- DAG ok: T1 -> T2/T4/T6 -> T3 (T2), T5 (T4) -> T7 (T3,T5,T6) -> T8 (T7); every Depends-on points to an earlier task.
- Owned paths disjoint within each parallel group (listed above); `client/messages/en/blast.json` only in T5; `hooks/index.ts` only in T4; `modules/index.ts` only in T3.
- Every R mapped: R1 T5 · R2 T2,T5 · R3 T2,T5 · R4 T7 · R5 T1,T2,T5 · R6 T2,T5 · R7 T6 · R8 T1,T3 · R9 T2 · R10 T3 · R11 T2,T5 · R12 T2,T3,T5 · R13 T2 · R14 T5 · R15 T5 · R16 T7,T8.
- Do-not-touch respected: no edits to existing `vendor/shared` files (new `blast.ts` in both copies + sync test), no migrations, no lock files, no `.env`, no `server/clones/`.
