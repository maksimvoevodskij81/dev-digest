# Multi-Agent Review - Implementation Plan
Spec: specs/2026-12-17-multi-agent-review/spec.md (status approved; NC-1 DECIDED = parallel, limit 3; NC-2..NC-12 use their stated defaults)
Worktree: `../devdigest-review`, branch `feat/multi-agent-review`. Feature A of the L07 fan-out; merges BEFORE feature B (export-to-ci).

## Recommendations
- R1 Reuse `p-queue` (already a server dependency, `server/src/platform/jobs.ts:40`) for the agent pool in `run-executor`. No new package, no lock file change.
- R2 Reuse `normalizePath` / `rangesOverlap` from `server/src/modules/eval/scoring.ts:56,63` for grouping (import only, no edit). Grouping stays pure code (no model call).
- R3 Do not edit `review-api.ts` for the start response. The start route has no response schema (`server/src/modules/reviews/routes.ts:27-44`), so the extra `multi_run_id` field can be typed by a NEW contract `MultiRunStartResponse = ReviewRunResponse.extend(...)` in the new file. The only edit of an existing contract file is `RunRequest.agent_ids` (allowed by spec NC-8).
- R4 Derive `queued` from a new nullable `agent_runs.started_at` column (set when the agent gets a pool slot), not from a new status value. `status` stays `running` for queued runs, so the boot reaper (`run.repo.ts:106`), the active-runs read (`run.repo.ts:29`) and the PR timeline keep working unchanged (NF-8).
- R5 Store the chosen agent ids on `multi_agent_runs.agent_ids` (jsonb). Only then can a column show "run deleted" (AC-24): `deleteAgentRun` removes the `agent_runs` row and its review (`run.repo.ts:79-92`), so the link alone is lost.
- R6 Put the multi-run findings query key UNDER `["reviews", prId]` (client INSIGHTS 2026-12-02, `client/src/lib/hooks/smart-diff.ts:12`): accept/dismiss (`useFindingAction`, `client/src/lib/hooks/reviews.ts:157-178`) then refreshes the tabs and the groups without new wiring.
- R7 Use `usePullDetail(prId)` in Configure run: `GET /pulls/:id` backfills `pr_files` (server INSIGHTS 2026-12-02, `server/src/modules/pulls/routes.ts:185-246`), so the AC-11 warning only shows when the diff is really empty. Plus a server guard (422) so no client can start an empty-diff multi-run.
- R8 Measurement (T16) spends real provider money with the work key (MEMORY). Run it once, by the user, after merge-ready code.

## Overview
The PR page gets a "Pick agents to run" picker; a new repo-scoped Multi-Agent Review area has a Configure run screen (estimate from past runs) and a results page (Columns / Tabs + detail, live status, View trace, "Where agents disagree"). The server links each start to one `multi_agent_runs` row, runs the chosen agents in parallel (limit 3), and exposes reads for the multi-run, its findings with a stable `FindingAttribution` (read by feature B), deterministic groups, and an estimate. A real 1-vs-3-agent measurement closes the feature.

## Requirements
AC-1, AC-2, AC-3, AC-4, AC-5 (picker); AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12 (Configure run); AC-13, AC-14, AC-15, AC-16, AC-17 (multi-run grouping service + API); AC-18, AC-19, AC-20, AC-21, AC-22, AC-23, AC-24, AC-25 (results: live status, columns, trace); AC-26, AC-27, AC-28, AC-29, AC-30, AC-31 (Tabs + detail); AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38 (grouping, disagree); AC-39, AC-40, AC-41 (attribution contract); AC-42, AC-43, AC-44 (return and re-run); AC-45, AC-46 (measurement). Text: see spec; not reworded here.

Fixed defaults (from the spec's NC defaults; the planner fixes the numbers):
| NC | Value used by this plan |
|---|---|
| NC-1 | `MULTI_AGENT_CONCURRENCY = 3` (DECIDED) |
| NC-2 | similar = same normalized file AND overlapping inclusive lines AND (same `category` OR Jaccard of title tokens >= `TITLE_JACCARD_MIN = 0.3`); tokens = lowercase, split on non-alphanumerics, drop tokens shorter than 3 chars. Superseded 2026-12-28, see NC-2 in spec.md |
| NC-3 | `ESTIMATE_SAMPLE = 10` last `done` local runs per agent |
| NC-4 | `MULTI_AGENT_MAX_AGENTS = 5` |
| NC-5 | Learn button disabled, hint "Available with Memory", no request |
| NC-6 | conflict = AC-36 rule; "severities differ" = the set of per-agent max severities among flagging agents has size > 1 |
| NC-7 | only `kind` null or `finding` is grouped; other kinds show in their agent column/tab only |
| NC-8 | additive `agent_ids` on `POST /pulls/:id/review` |
| NC-9 | `/repos/:repoId/multi-agent` (home) and `/repos/:repoId/multi-agent/[multiRunId]` (results) |
| NC-10 | exactly the six AC-39 fields |
| NC-11 | security, stack-specific, conventions agents; 1 run per arm |
| NC-12 | disagree block shown above the mode content in both modes; labels as quoted in the spec |

## Affected modules & contracts
| Package | Files |
|---|---|
| server (contract) | NEW `src/vendor/shared/contracts/multi-agent.ts` (+ identical `client/src/vendor/shared/contracts/multi-agent.ts`); additive `agent_ids` in `src/vendor/shared/contracts/platform.ts:261-265` (+ client copy). Barrel `index.ts` NOT changed: import by path `@devdigest/shared/contracts/multi-agent.js` (server) / `@devdigest/shared/contracts/multi-agent` (client), as `run-cost.ts` is imported today (`server/src/modules/reviews/repository/run.repo.ts:5`, `client/src/lib/hooks/reviews.ts:9`). |
| server (schema) | `src/db/schema/runs.ts` + one NEW generated migration `src/db/migrations/0017_*.sql` + `meta/` |
| server (reviews) | `modules/reviews/run-executor.ts`, `modules/reviews/repository/run.repo.ts`, `modules/reviews/repository.ts`, `modules/reviews/service.ts`, `modules/reviews/routes.ts`, NEW `modules/reviews/agent-selection.ts` |
| server (multi-agent, new) | `modules/multi-agent/{constants,helpers,grouping,repository,service,routes}.ts`; one line in `modules/index.ts` (SHARED) |
| client | NEW `src/lib/hooks/multi-agent.ts`; one line in `src/lib/hooks/index.ts` (SHARED); moved `src/components/run-trace-drawer/`, `src/components/turn-into-eval-button/`; PR page picker; new route `src/app/repos/[repoId]/multi-agent/**`; `src/vendor/ui/nav.ts` (SHARED, one NAV item); NEW `messages/en/multiAgent*.json`; edit `messages/en/prReview.json` |
| not touched | `reviewer-core/`, `agent-runner/`, `e2e/`, `mcp-server/`, any `ci` module/page, `server/src/db/schema/ci.ts`, existing migrations, `client/src/lib/api.ts` (generic `api.get/post` is enough), shared barrels |

### New contract `multi-agent.ts` (names fixed here; Zod schema + inferred type for each)
- consts: `MULTI_AGENT_CONCURRENCY = 3`, `MULTI_AGENT_MAX_AGENTS = 5`
- `FindingAttribution { finding_id: string; review_id: string; run_id: string; agent_id: string|null; agent_name: string|null; source: 'local'|'ci' }`  <- the ONLY shape B reads (AC-39, AC-41). Doc comment: "additive changes only after merge".
- `MultiRunRunStatus = 'queued'|'running'|'done'|'failed'|'cancelled'`; `MultiRunStatus = 'running'|'done'|'failed'`
- `MultiRunRun { run_id: string|null; run_deleted: boolean; agent_id; agent_name; status: MultiRunRunStatus|null; error; duration_ms; tokens_in; tokens_out; cost_usd; findings_count; grounding }` (nullable numbers; `status` null only when `run_deleted`)
- `MultiRun { id; pr_id; ran_at; status: MultiRunStatus; runs: MultiRunRun[] }`; `MultiRunLatest { multi_run: MultiRun|null }`
- `AttributedFinding { attribution: FindingAttribution; finding: FindingRecord }` (imports `FindingRecord` from `./review-api.js`)
- `GroupVerdict { agent_id; agent_name; run_status: MultiRunRunStatus|null; verdict: 'flagged'|'did_not_flag'|'no_result'; max_severity: Severity|null; count: number }`
- `FindingGroup { key: string; file; start_line; end_line; is_conflict: boolean; members: AttributedFinding[]; verdicts: GroupVerdict[] }`
- `MultiRunFindings { findings: AttributedFinding[]; groups: FindingGroup[] }`
- `AgentEstimate { agent_id; sample_size: number; mean_duration_ms: number|null; mean_cost_usd: number|null; cost_partial: boolean }`; `RunEstimate { agents: AgentEstimate[]; total: { agents: number; duration_ms: number|null; cost_usd: number|null; partial: boolean } }`
- `MultiRunStartResponse = ReviewRunResponse.extend({ multi_run_id: z.string().optional() })`
- `EstimateQuery { agent_ids: string }` (comma-separated, parsed in route)

### New HTTP surface (multi-agent module, all workspace-scoped via `getContext`)
| Route | Returns | AC |
|---|---|---|
| `POST /pulls/:id/review` body `{agent_ids: string[]}` (existing route, additive) | `MultiRunStartResponse` | AC-3, AC-13, AC-14, AC-16 |
| `GET /multi-runs/:id` | `MultiRun` (404 other workspace / unknown) | AC-15, AC-17, AC-20, AC-24 |
| `GET /pulls/:id/multi-runs/latest` | `MultiRunLatest` | AC-15, AC-42, AC-43, AC-44 |
| `GET /multi-runs/:id/findings` | `MultiRunFindings` | AC-32..AC-36, AC-39, AC-40 |
| `GET /multi-runs/estimate?agent_ids=a,b` | `RunEstimate` | AC-7..AC-10, NF-5 |

## Architecture
```mermaid
flowchart LR
  subgraph client
    Picker[PR page AgentPicker] --> Hooks[lib/hooks/multi-agent.ts]
    Configure[ConfigureRun] --> Hooks
    Results[MultiRunResults: Columns / Tabs / DisagreeBlock] --> Hooks
    Results -->|one EventSource per running run| SSE
  end
  Hooks -->|POST /pulls/:id/review agent_ids| RR[reviews routes -> ReviewService.runMultiReview]
  Hooks -->|GET multi-runs, findings, estimate| MA[multi-agent routes -> MultiAgentService]
  RR --> Tx[(tx: multi_agent_runs + linked agent_runs)]
  RR --> Exec[ReviewRunExecutor: diff+intent once, PQueue limit 3, started_at]
  Exec --> DB[(agent_runs, reviews, findings, run_traces)]
  Exec --> SSE[runBus SSE /runs/:id/events]
  MA --> Repo[MultiAgentRepository] --> DB
  MA --> Pure[helpers.ts + grouping.ts pure]
```
Layering (onion): contract (ring 1) -> `helpers.ts`/`grouping.ts`/`agent-selection.ts` pure (ring 1) -> services (ring 3, own the start transaction) -> repositories (ring 4) -> routes (ring 5, `getContext` + one service call). Attribution chain: `findings.review_id -> reviews.run_id -> agent_runs (agent_id, source, multi_agent_run_id) -> agents.name`. `agent_id` is taken from `agent_runs.agent_id` (FK `set null`, `runs.ts:13`), NOT from `reviews.agent_id` (no FK, stale after delete) - this makes AC-40 hold.

## Tasks

### T1 Shared contract `multi-agent.ts` + `RunRequest.agent_ids`
- Action: Create the new contract file (shapes listed above) in both vendor copies, byte-identical. Add `agent_ids: z.array(z.string()).optional()` to `RunRequest` in both `platform.ts` copies (additive; `agentId`/`all` unchanged). Add a contract unit test.
- Package / Type: server (+ client copy) / backend
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/multi-agent.ts` (new), `client/src/vendor/shared/contracts/multi-agent.ts` (new), `server/src/vendor/shared/contracts/platform.ts`, `client/src/vendor/shared/contracts/platform.ts`, `server/test/multi-agent-contract.test.ts` (new)
- Covers: AC-14, AC-39, AC-41
- Depends-on: -
- Acceptance: test parses a valid `FindingAttribution` with `agent_id: null` and rejects a missing `run_id`; `RunRequest.parse({agentId:'x'})`, `({all:true})`, `({agent_ids:['a']})` all pass; sync test green - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/multi-agent-contract.test.ts test/vendor-shared-sync.test.ts && cd ../client && pnpm typecheck`
- Gotchas: implementers must use Write/Edit (not Bash) under `vendor/shared` (server INSIGHTS 2026-12-10, `.claude/hooks/implementer-guard.mjs`). Contract files use `./x.js` imports; the client needs `extensionAlias` for VALUE imports (client INSIGHTS 2026-12-02, `client/next.config.mjs`) - already configured, but open a page in the browser in T14.

### T2 Schema: link, started_at, agent_ids + generated migration
- Action: In `runs.ts` add `agent_runs.multi_agent_run_id uuid null references multi_agent_runs.id on delete set null` (+ index), `agent_runs.started_at timestamptz null`, `multi_agent_runs.agent_ids jsonb not null default '[]'` typed `string[]`. Use a lazy reference (`() => multiAgentRuns.id`; `multiAgentRuns` is declared below `agentRuns`, `runs.ts:43`). Run `pnpm db:generate` (new `0017_*.sql` + meta), then `pnpm db:migrate` on the worktree's own DB.
- Package / Type: server / backend
- Skills: drizzle-orm-patterns
- Owned paths: `server/src/db/schema/runs.ts`, `server/src/db/migrations/0017_*.sql` (new, generated), `server/src/db/migrations/meta/_journal.json`, `server/src/db/migrations/meta/0017_snapshot.json` (new, generated)
- Covers: AC-13, AC-20, AC-24
- Depends-on: -
- Acceptance: generated SQL only ADDs columns/index/FK (no DROP, no change to other tables); `git diff --stat server/src/db/migrations` shows only new files + `_journal.json` - verify with `cd server && pnpm db:generate && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
- Gotchas: never hand-edit a migration; if the implementer guard blocks the generate command, the main session runs `pnpm db:generate` (server INSIGHTS 2026-12-09). Feature B regenerates its own migration after A merges (spec, SHARED item 5).

### T3 Executor: parallel agents (limit 3) + run repository additions
- Action: In `run-executor.ts` replace the sequential `for` loop (`run-executor.ts:124-151`) with a `PQueue({ concurrency: MULTI_AGENT_CONCURRENCY })` over the jobs; diff + intent stay loaded ONCE before the pool (`:109-122`); each job calls `repo.markRunStarted(runId)` and logs `Agent slot acquired` before `runOneAgent`; per-job try/catch keeps failures isolated; `executeRuns` resolves after all jobs settle. Add to `run.repo.ts` + `ReviewRepository` facade: `markRunStarted(runId)` (sets `started_at = now()` only while `status='running'`), `createMultiAgentRun(db, {workspaceId, prId, agentIds}) -> id`, and an optional `multiAgentRunId` on `createAgentRun` values. Repository functions take a `Db` so a transaction handle can be passed.
- Package / Type: server / backend
- Skills: typescript-expert, drizzle-orm-patterns
- Owned paths: `server/src/modules/reviews/run-executor.ts`, `server/src/modules/reviews/repository/run.repo.ts`, `server/src/modules/reviews/repository.ts`, `server/test/run-executor-parallel.test.ts` (new)
- Covers: AC-20, AC-23 (isolation), AC-10 (behaviour the estimate assumes), NC-1
- Depends-on: T1, T2
- Acceptance: new unit test with a fake repo/LLM (pattern of `server/test/run-executor-skills.test.ts`): 5 jobs with a deferred LLM -> at most 3 `runOneAgent` in flight at once, jobs 4-5 call `markRunStarted` only after a slot frees; one job throws -> the other 4 complete `done`; diff loader called once; pre-work failure still fails all runs (`failAll`). Existing executor tests still green - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/run-executor-parallel.test.ts test/run-executor-skills.test.ts test/run-executor-intent.test.ts test/run-executor-project-context.test.ts`
- Gotchas: `RunLogger.forRun` returns a new logger per run (`server/src/platform/run-logger.ts:45`), so concurrent runs do not share mutable state; keep per-run logging through it. The change also makes the existing "Run all" path parallel (intended by NC-1). Do not change prompt building, diff prep or persistence (spec Non-goals). Editing server code kills live runs under `tsx watch` (server INSIGHTS 2026-12-10).

### T4 Review start: `agent_ids` -> one multi-run (validation, transaction)
- Action: NEW pure `agent-selection.ts`: `validateAgentSelection(ids: string[], known: Set<string>, max: number): { ok: true; ids: string[] } | { ok: false; reason: 'empty'|'too_many'|'unknown'|'duplicate'; detail?: string[] }`. `ReviewService.runMultiReview(workspaceId, prId, agentIds, logger)`: resolve agents of the workspace (`agentsRepo.list`, `server/src/modules/agents/repository.ts:54`), validate -> `ValidationError` (422) on any failure; PR not found -> `NotFoundError`; `getPrFiles(prId)` empty -> `ValidationError` code `diff_not_loaded`; then in ONE `container.db.transaction` create the `multi_agent_runs` row (with `agent_ids` in selection order) and the linked `agent_runs` rows; then fire `executor.executeRuns` as today (`service.ts:133`); return `{ pr_id, runs, reviews: [], multi_run_id }`. Route `POST /pulls/:id/review`: when `body.agent_ids !== undefined` call `runMultiReview`, else the old path unchanged (`routes.ts:31-43`). Rate limit untouched.
- Package / Type: server / backend
- Skills: fastify-best-practices, drizzle-orm-patterns, onion-architecture, zod, security
- Owned paths: `server/src/modules/reviews/agent-selection.ts` (new), `server/src/modules/reviews/service.ts`, `server/src/modules/reviews/routes.ts`, `server/test/agent-selection.test.ts` (new), `server/test/multi-agent-start.it.test.ts` (new)
- Covers: AC-3, AC-11 (server guard), AC-13, AC-14, AC-16, AC-17 (start side), NF-6, NF-8
- Depends-on: T3
- Acceptance: unit: empty / 6 ids / unknown id / duplicate -> each reason. Integration (`*.it.test.ts`, mock LLM): `{agent_ids:[a,b,c]}` -> 200 with `multi_run_id`, one `multi_agent_runs` row, 3 `agent_runs` with that id; `{agentId}` and `{all:true}` -> no `multi_run_id`, rows with null link; `[]`, 6 ids, an id of another workspace -> 422 and NO new `multi_agent_runs`/`agent_runs` rows; PR with no `pr_files` -> 422 `diff_not_loaded`; `GET /pulls/:id/runs` output for a single run unchanged - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/agent-selection.test.ts && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/multi-agent-start.it.test.ts test/reviews.it.test.ts`
- Gotchas: `ValidationError` is always 422 (server INSIGHTS 2026-12-08, `server/src/platform/errors.ts:27`). Transaction pattern: `server/src/modules/skills/service.ts:49`. Fastify may pass `null` body (`req.body ?? {}` already handles it, `routes.ts:32`). Use `waitForPrRuns` (`server/test/helpers/runs.ts`) before asserting persisted rows. `reviews.it.test.ts` finding-actions can flake under load: re-run once (server INSIGHTS 2026-12-08). No secrets in the error text (NF-7).

### T5 Multi-agent pure core: status, attribution, estimate, grouping
- Action: NEW `constants.ts` (`ESTIMATE_SAMPLE = 10`, `TITLE_JACCARD_MIN = 0.3`, `GROUPABLE_KINDS`). NEW `helpers.ts`: `toRunStatus(row: {status, startedAt}) -> MultiRunRunStatus` (`running` + `startedAt` null -> `queued`); `deriveMultiRunStatus(runs) -> MultiRunStatus` (running if any queued/running; done if >= 1 done; else failed, incl. zero remaining runs); `toMultiRunRuns(agentIds, rows, agentNames) -> MultiRunRun[]` (one entry per stored agent id in order; missing run -> `run_deleted: true`); `toAttribution(findingId, reviewId, runRow, agentName) -> FindingAttribution`; `estimateRun(agentIds, samples, concurrency) -> RunEstimate` (per agent mean of `done` samples; null cost samples -> `mean_cost_usd` null + `cost_partial`; no samples -> sample_size 0, excluded from totals, `partial`; total time = sum over waves of size `concurrency` (selection order) of the max known duration in the wave; total cost = sum of known means). NEW `grouping.ts`: `titleTokens(s)`, `jaccard(a,b)`, `isSimilar(a,b)`, `groupFindings(items: AttributedFinding[], runs: MultiRunRun[]) -> FindingGroup[]` (filters to groupable kinds; stable pre-sort by normalized file, start, end, agent order, finding id; union-find single-link over pairs within a file; group range = min start / max end; verdict per run in `runs` order: `done` -> flagged/did_not_flag with `max_severity` and `count`; any other status or `run_deleted` -> `no_result`; `is_conflict` per NC-6; groups ordered by file, start_line, end_line, then first member id; `key` = file:start-end:firstId). Members carry the original `FindingRecord` object untouched.
- Package / Type: server / core
- Skills: typescript-expert, onion-architecture
- Owned paths: `server/src/modules/multi-agent/constants.ts` (new), `server/src/modules/multi-agent/helpers.ts` (new), `server/src/modules/multi-agent/grouping.ts` (new), `server/test/multi-agent-helpers.test.ts` (new), `server/test/multi-agent-grouping.test.ts` (new)
- Covers: AC-7, AC-8, AC-9, AC-10, AC-15 (status rule), AC-20 (queued), AC-24 (run_deleted), AC-32, AC-33, AC-34, AC-35, AC-36, AC-39 (mapping), AC-40 (null agent)
- Depends-on: T1
- Acceptance: tests named `groups overlapping same-file findings across agents`, `chain overlap is transitive` (EC-19), `does not group different files or disjoint lines`, `same category OR title jaccard >= 0.3`, `same agent duplicates -> count 2` (EC-10), `failed agent -> no_result, not did_not_flag` (AC-35), `conflict when one done agent did not flag`, `conflict when max severities differ`, `no conflict when all agree`, `non-finding kinds are not grouped` (NC-7), `deterministic: shuffled input -> identical output`, `members deep-equal the input findings` (AC-33), `300 findings group in < 50 ms` (NF-2), estimate `no history -> partial, excluded`, `null cost -> unknown, partial`, `5 agents, limit 3 -> wave max sum`, status `queued/running/done/failed` derivation - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/multi-agent-helpers.test.ts test/multi-agent-grouping.test.ts`
- Gotchas: import `normalizePath`, `rangesOverlap` from `../eval/scoring.js` (`server/src/modules/eval/scoring.ts:56,63`), do not copy or edit them. No Fastify/Drizzle/Container imports in these files.

### T6 Multi-agent module: repository, service, routes, registration
- Action: `MultiAgentRepository(db)`: `getMultiRun(ws, id)`, `latestForPr(ws, prId)`, `runsForMultiRun(ws, id)` (agent_runs left join agents), `findingsForRuns(ws, runIds)` (reviews by `run_id` + findings + run source + agent name, one query), `estimateSamples(ws, agentIds, n)` (ONE query, `row_number() over (partition by agent_id order by ran_at desc) <= n`, `status='done'`, `source='local'`; NF-5). `MultiAgentService(container)`: `get`, `latest`, `findings` (maps rows via `findingRowToDto` from `../reviews/helpers.js:34` + T5 helpers, then `groupFindings`), `estimate` (rejects > `MULTI_AGENT_MAX_AGENTS` or unknown ids with `ValidationError`). Routes: the four GETs from the table above; `IdParams` for ids; unknown or other-workspace id -> `NotFoundError` (404). Register `multiAgent` in `modules/index.ts` (one import + one entry).
- Package / Type: server / backend
- Skills: fastify-best-practices, drizzle-orm-patterns, onion-architecture, zod, security
- Owned paths: `server/src/modules/multi-agent/repository.ts` (new), `server/src/modules/multi-agent/service.ts` (new), `server/src/modules/multi-agent/routes.ts` (new), `server/src/modules/index.ts` (SHARED: one line), `server/test/multi-agent-routes.test.ts` (new), `server/test/multi-agent.it.test.ts` (new)
- Covers: AC-7, AC-15, AC-17, AC-24, AC-25 (stored data only), AC-32, AC-39, AC-40, AC-42/AC-43 (latest read), NF-2, NF-5, NF-7
- Depends-on: T2, T5
- Acceptance: integration: seed a multi-run with 3 runs (done / failed / running+started_at null) -> `GET /multi-runs/:id` statuses `done/failed/queued`, multi status `running`; all failed -> `failed`; delete one run via `DELETE /runs/:id` -> that entry `run_deleted: true`, read still 200; other workspace -> 404; `latest` returns newest and `{multi_run:null}` for a PR without one; `findings` returns one attribution per finding with the six fields; after deleting the agent `agent_id` and `agent_name` are null while the finding text is unchanged (AC-40); estimate with 12 past runs uses 10, null cost -> `mean_cost_usd: null`; 3 x 100 findings read < 500 ms locally (NF-2, logged, not a hard CI gate). Route unit test (mock container): param validation, 404 mapping - verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/multi-agent.it.test.ts`
- Gotchas: routes must not touch `container.db` (onion CRITICAL). Every repository query is scoped by `workspaceId`. `GET /multi-runs/estimate` must be registered so it does not get shadowed by `/multi-runs/:id` (Fastify static segments win, but add a route test). Multi-line route definitions are invisible to the endpoint extractor (server INSIGHTS 2026-12-08); prefer `app.get('/path', ...` on one line.

### T7 Client hooks `multi-agent.ts`
- Action: NEW hooks: `useStartMultiReview()` (POST `/pulls/:prId/review` `{agent_ids}` -> `MultiRunStartResponse`; on success invalidate `["pr-runs", prId]`, `["pr-active-runs", prId]`, `["multi-run-latest", prId]`); `useMultiRun(id)` key `["multi-run", id]`, `refetchInterval` 3000 ms while `status === 'running'` (NF-1); `useLatestMultiRun(prId)` key `["multi-run-latest", prId]`; `useMultiRunFindings(id, prId)` key `["reviews", prId, "multi-run", id]` (R6); `useRunEstimate(agentIds)` key `["multi-run-estimate", sortedIds]`, disabled when empty. Export from the barrel.
- Package / Type: client / ui
- Skills: react-best-practices, typescript-expert
- Owned paths: `client/src/lib/hooks/multi-agent.ts` (new), `client/src/lib/hooks/multi-agent.test.tsx` (new), `client/src/lib/hooks/index.ts` (SHARED: one export line)
- Covers: AC-3, AC-12, AC-14, AC-20 (poll fallback), AC-25, AC-28 (invalidation path), AC-42
- Depends-on: T1
- Acceptance: tests with mocked fetch: start sends exactly `{agent_ids:[...]}` to `/pulls/p1/review`; multi-run polls while running and stops when done; findings key starts with `["reviews","p1"]` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/lib/hooks/multi-agent.test.tsx`
- Gotchas: type-only imports from the contract where possible; `pnpm test -- <path>` does not filter (client INSIGHTS 2026-12-08).

### T8 Move RunTraceDrawer + TurnIntoEvalButton to shared components; show dropped findings
- Action: `git mv` `.../pulls/[number]/_components/RunTraceDrawer` -> `client/src/components/run-trace-drawer/` and `.../FindingCard/_components/TurnIntoEvalButton` -> `client/src/components/turn-into-eval-button/` (folders keep their anatomy and tests). Update importers: `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `.../_components/FindingCard/FindingCard.tsx`. In `TraceBody` add a "Grounding" block under Stats listing every log line matching `grounding dropped "<title>": <reason>` (pure helper `droppedFromLog(log)` in `run-trace-drawer/helpers.ts`; the line format comes from `reviewer-core/src/review/run.ts:210`), rendered as text.
- Package / Type: client / ui
- Skills: frontend-architecture, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/**` (removed), `client/src/components/run-trace-drawer/**` (new), `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/_components/TurnIntoEvalButton/**` (removed), `client/src/components/turn-into-eval-button/**` (new), `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx`, `client/messages/en/runs.json` (one new key group `trace.grounding.*`)
- Covers: AC-22, AC-29 (reuse)
- Depends-on: -
- Acceptance: all moved tests pass at the new path; new tests `droppedFromLog parses title and reason`, `TraceBody lists dropped findings and kept/total text`; `grep -rn "_components/RunTraceDrawer\|_components/TurnIntoEvalButton" client/src` finds nothing - verify with `cd client && pnpm typecheck && pnpm test`
- Gotchas: tests rendering `FindingCard` need the `eval` messages (client INSIGHTS 2026-12-09). The Turn into eval modal must stay portaled (client INSIGHTS 2026-12-10). `runs.json` is not used by feature B (B uses `ci.json`).

### T9 PR page: "Pick agents to run" picker (replaces RunReviewDropdown)
- Action: NEW `_components/AgentPicker/` (popover/dropdown panel with kit `Checkbox` per agent: name, model, "disabled" label; merged/closed warning kept; start button "Run multi-agent review (N)" disabled at N=0 and while pending; >5 ticked -> further boxes disabled with a hint (NC-4); "Configure run" link to `/repos/:repoId/multi-agent?pr=<prId>&agents=<ids>&new=1`; "Last multi-agent review" link to `/repos/:repoId/multi-agent/<id>` when `useLatestMultiRun(prId)` has one; 429 -> readable message from `prReview.picker.rateLimited`). Keeps the `onRunStart / onRunsStarted / onRunSettled` props so `RunStatus` keeps streaming (`PrDetailHeader.tsx:97-102`). Delete the `RunReviewDropdown` folder; swap the import in `PrDetailHeader.tsx`. Strings in `prReview.json` under `picker.*`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library, next-best-practices
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/AgentPicker/**` (new), `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/**` (removed), `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.tsx`, `client/messages/en/prReview.json`
- Covers: AC-1, AC-2, AC-3, AC-4, AC-5, AC-44, NF-4 (checkbox names), NF-6, EC-5, EC-18
- Depends-on: T7
- Acceptance: `AgentPicker.test.tsx`: lists every agent incl. disabled label; button disabled at 0, reads "Run multi-agent review (2)" at 2; click posts `{agent_ids:[a,b]}` and calls `onRunsStarted` with run ids; merged PR shows the warning and still allows the run; Configure link carries pr and agents; latest link shown when a multi-run exists; 6th checkbox disabled - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/AgentPicker"`
- Gotchas: use `fireEvent` (no user-event, client INSIGHTS 2026-11-22). `PrDetailHeader` needs `repoId` for the links: read it from `useParams()` inside `AgentPicker` (no prop drilling through `page.tsx`, which T8 owns).

### T10 Configure run component
- Action: NEW `multi-agent/_components/ConfigureRun/`: PR selector (`usePulls(repoId)`), agent checklist (max 5), per-agent estimate row (`useRunEstimate`): mean time, mean cost (`formatCost` from `client/src/components/run-cost-badge/format`, null -> "-"), "based on N runs" / "no history"; total row: time, cost, agents, "partial" marker; diff warning when `usePullDetail(prId).files.length === 0` (start disabled); start button "Run multi-agent review (N)" -> `useStartMultiReview` -> `router.push(/repos/:repoId/multi-agent/<multi_run_id>)`. Props: `{ repoId, initialPrId?, initialAgentIds? }`. Pure helpers (`formatEstimate`, `toggleAgent`) in `helpers.ts`. Strings in NEW `messages/en/multiAgentConfigure.json`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/multi-agent/_components/ConfigureRun/**` (new), `client/messages/en/multiAgentConfigure.json` (new)
- Covers: AC-4 (preselect), AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, NF-4
- Depends-on: T7
- Acceptance: `ConfigureRun.test.tsx` with fake estimate: "no history" row + total "partial"; null cost shows "-" never "$0.00"; total time shown from the server value; empty-diff PR shows the warning and the start is disabled; start navigates to the results URL; preselected PR and agents from props - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/repos/[repoId]/multi-agent/_components/ConfigureRun"`
- Gotchas: `usePullDetail` also backfills `pr_files` (R7). Wrap kit `Toggle`/controls with visible or sr-only labels (client INSIGHTS 2026-12-02).

### T11 Agent columns (live status, live log, View trace)
- Action: NEW `multi-agent/_components/MultiRunResults/_components/AgentColumns/` with child `_components/AgentColumn/`. Props `{ multiRun: MultiRun; prNumber?: number }`. Each column: agent name ("deleted agent" when null), status text + icon (not colour only), cost (`formatCost`), duration; while status is `queued`/`running` it opens `useRunEvents([run_id])` (one SSE per run, NF-3) and renders `LiveLogStream` with `eventsToLog`; otherwise renders `traceLog(useRunTrace(run_id))` (AC-21, AC-25); when the stream ends it invalidates `["multi-run", id]`; failed/cancelled shows `error`; `run_deleted` shows "run deleted" and no trace link; "View trace" opens `RunTraceDrawer` from `@/components/run-trace-drawer` with `running={false}` and `costUsd`. Status changes go to an `aria-live="polite"` region. Strings in NEW `messages/en/multiAgentRun.json`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/_components/AgentColumns/**` (new), `client/messages/en/multiAgentRun.json` (new)
- Covers: AC-19, AC-20, AC-21, AC-22 (entry point), AC-23, AC-24, AC-25, NF-1, NF-3, NF-4
- Depends-on: T7, T8
- Acceptance: tests with mocked `EventSource`: queued -> running -> done labels update without remount; one failed column shows its error and trace link while another shows done; `run_deleted` column has no trace link; finished multi-run opens no `EventSource` and shows the trace log; null cost shows "-" - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/_components/AgentColumns"`
- Gotchas: `useRunEvents` toasts every `error` event (`client/src/lib/hooks/reviews.ts:207`); acceptable, do not change the hook. Drawer opened with `running={false}` so it never opens a second SSE for the same run (NF-3).

### T12 Tabs + finding detail
- Action: NEW `.../MultiRunResults/_components/AgentTabs/` (kit `Tabs`, one tab per run with status text; list of that run's findings from `MultiRunFindings.findings` filtered by `attribution.run_id`, accepted/dismissed state visible) with child `_components/FindingDetail/` (confidence 0..1 via `ConfidenceNum`, severity, category, file:lines, rationale and suggestion through `Markdown`, "No suggested fix" when empty; Accept/Dismiss via `useFindingAction({ prId })`; `TurnIntoEvalButton` from `@/components/turn-into-eval-button`; Learn button disabled with hint (NC-5)). Failed run / no review -> error text or "No findings yet" (AC-31). Strings in NEW `messages/en/multiAgentFindings.json`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library, security
- Owned paths: `client/src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/_components/AgentTabs/**` (new), `client/messages/en/multiAgentFindings.json` (new)
- Covers: AC-26, AC-27, AC-28, AC-29, AC-30, AC-31, AC-40 (UI "deleted agent"), NF-4
- Depends-on: T7, T8
- Acceptance: tests: one tab per agent; selecting a finding shows confidence, suggestion or "No suggested fix", file and lines; Accept posts `/findings/:id/accept`; Turn into eval disabled until accepted/dismissed; Learn disabled and sends nothing; failed run tab shows its error, not an empty list; model text with `<script>` renders as text - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/_components/AgentTabs"`
- Gotchas: tests need the `eval` messages for `TurnIntoEvalButton` (client INSIGHTS 2026-12-09).

### T13 "Where agents disagree" block
- Action: NEW `.../MultiRunResults/_components/DisagreeBlock/`: props `{ groups: FindingGroup[]; runs: MultiRunRun[] }`; per group: file + merged line range, one verdict cell per run (severity badge via `SeverityBadge` with `count`, "did not flag", or "no result (failed)"), conflict marker (text + icon); "Show only conflicts" toggle (labelled); empty conflict state text; expand a group -> each member's agent name ("deleted agent" when null), original title and rationale; fewer than 2 `done` runs -> "needs at least two agents" message. Pure `visibleGroups(groups, onlyConflicts)` and `finishedCount(runs)` in `helpers.ts`. Strings in NEW `messages/en/multiAgentDisagree.json`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/_components/DisagreeBlock/**` (new), `client/messages/en/multiAgentDisagree.json` (new)
- Covers: AC-34, AC-35, AC-36 (display), AC-37, AC-38, NF-4
- Depends-on: T7
- Acceptance: tests: cells show severity+count / "did not flag" / "no result (failed)"; toggle hides non-conflicts; no conflicts -> empty-state text; one finished agent -> the "at least two agents" text; expanding shows member agent names and original titles - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/_components/DisagreeBlock"`
- Gotchas: reuse `SeverityBadge` `count` prop (client INSIGHTS 2026-11-22). No grouping logic on the client: groups come from the server (T5/T6).

### T14 Results shell, routes, home view, sidebar entry
- Action: NEW `multi-agent/_components/MultiRunResults/MultiRunResults.tsx` (+ `index.ts`, `helpers.ts`, test): props `{ repoId, multiRunId, onStartNew? }`; loads `useMultiRun` + `useMultiRunFindings`; header with PR, start time, status and "Start new review" (links to Configure with the same PR and agents); mode switch "Columns" / "Tabs + detail" persisted in `localStorage` key `devdigest.multiAgent.viewMode` (pure `readMode/writeMode`); renders `DisagreeBlock` (NC-12) then `AgentColumns` or `AgentTabs`. NEW `multi-agent/_components/MultiAgentHomeView/`: with `pr` and not `new=1` and a latest multi-run -> renders `MultiRunResults` for it (AC-42); otherwise `ConfigureRun` with `initialPrId`/`initialAgentIds` (AC-43); never starts a run on open. Thin pages: `multi-agent/page.tsx` (reads `params.repoId` + `searchParams` pr, agents, new) and `multi-agent/[multiRunId]/page.tsx`. Add ONE NAV item `{ key: "multi-agent", label: "Multi-Agent Review", icon: "Users", href: "/repos/:repoId/multi-agent" }` to the WORKSPACE group in `nav.ts` (no `gKey`, no SHORTCUTS change, to keep the SHARED diff to one line). Strings in NEW `messages/en/multiAgent.json`.
- Package / Type: client / ui
- Skills: frontend-architecture, next-best-practices, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/multi-agent/page.tsx` (new), `client/src/app/repos/[repoId]/multi-agent/[multiRunId]/page.tsx` (new), `client/src/app/repos/[repoId]/multi-agent/_components/MultiAgentHomeView/**` (new), `client/src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/MultiRunResults.tsx` (new), `.../MultiRunResults/index.ts` (new), `.../MultiRunResults/helpers.ts` (new), `.../MultiRunResults/MultiRunResults.test.tsx` (new), `client/src/vendor/ui/nav.ts` (SHARED: one NAV item), `client/messages/en/multiAgent.json` (new)
- Covers: AC-6 (sidebar), AC-12 (target page), AC-18, AC-25, AC-42, AC-43, NF-4
- Depends-on: T10, T11, T12, T13
- Acceptance: tests: mode switch toggles and survives remount (localStorage); home with a latest multi-run shows results + "Start new review", without one shows Configure run, and no POST is sent on open; sidebar contains "Multi-Agent Review" (label from `shell.json` `nav.multi-agent`, already present). Browser once: open `/repos/<id>/multi-agent` in `pnpm dev` (contract VALUE import check, client INSIGHTS 2026-12-02) - verify with `cd client && pnpm typecheck && pnpm test`
- Gotchas: `page.tsx` stays thin (params -> view). Consumers of `NAV` (`useShellCommands.ts`, `useGlobalShortcuts.ts`, `Sidebar.tsx`) must not be edited (spec SHARED item 1). Feature B adds its CI Runs item to the same file: expect a one-line merge conflict on B's side.

### T15 Fan-out and boundary check
- Action: Run all package checks and the boundary check; fix nothing outside owned paths (report instead).
- Package / Type: server, client / test
- Skills: -
- Owned paths: none (read-only verification)
- Covers: AC-41 (no rename/removal of contract fields), NF-8, spec "Ownership and boundaries"
- Depends-on: T4, T6, T9, T14
- Acceptance: `git diff --name-only main...HEAD` shows no path under `agent-runner/`, `reviewer-core/`, `e2e/`, `mcp-server/`, `server/src/modules/ci*`, `server/src/db/schema/ci.ts`, client CI pages, and no modified (only added) file in `server/src/db/migrations/` except `meta/_journal.json`; shared-file diffs are one line each in `modules/index.ts`, `lib/hooks/index.ts`, `nav.ts`; all suites green - verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test && cd ../client && pnpm typecheck && pnpm test`
- Gotchas: client `ProjectContextView` test failure was a real mock bug, now fixed (client INSIGHTS 2026-12-10); read the first error line before calling anything flaky.

### T16 Measurement: 1 agent vs 3 agents (manual, real providers)
- Action: On one demo PR (same head SHA), with the server and client running in the worktree: run 1 agent (security) via the picker, then 3 agents (security, stack-specific, conventions) via Configure run. Read the numbers from `GET /multi-runs/:id` / `agent_runs`. Write `measurement.md`: per run `agent_runs` id, agent, model, tokens in/out, cost (or "unknown"), duration, findings count, grounding; totals and measured ratios (tokens, cost, wall-clock = multi-run end minus start) 3 vs 1; repeats done (1 per arm, NC-11); factors that move the ratio (shared diff + intent prep, provider caching, answer length, parallel execution with limit 3 instead of sequential); no adjusted numbers.
- Package / Type: docs / docs
- Skills: -
- Owned paths: `specs/2026-12-17-multi-agent-review/measurement.md` (new)
- Covers: AC-45, AC-46
- Depends-on: T15
- Acceptance: file exists; every `agent_runs` id in it is found by `psql`/`GET /pulls/:id/runs` with the same numbers; each ratio has its two inputs next to it - verify with `test -f specs/2026-12-17-multi-agent-review/measurement.md && grep -c "agent_runs" specs/2026-12-17-multi-agent-review/measurement.md`
- Gotchas: uses the user's real (work) provider keys and costs money (MEMORY): run only after the user says go. Open the PR page first so `pr_files` exist (server INSIGHTS 2026-12-02). Do not edit server code while the runs are live (server INSIGHTS 2026-12-10). AC-46 text mentions "sequential execution"; after NC-1 the factor to state is "parallel execution, limit 3".

## Parallel groups
`[T1, T2, T8]` -> `[T3, T5, T7]` -> `[T4, T6, T9, T10, T11, T12, T13]` -> `[T14]` -> `[T15]` -> `[T16]`
- Exact deps: T3<-T1,T2; T5<-T1; T7<-T1; T4<-T3; T6<-T2,T5; T9<-T7; T10<-T7; T11<-T7,T8; T12<-T7,T8; T13<-T7; T14<-T10..T13; T15<-T4,T6,T9,T14; T16<-T15.
- Owned paths inside each group are disjoint (checked: T4 vs T6 = reviews files vs multi-agent files + `modules/index.ts`; T9..T13 = separate folders and separate i18n files; only T8 touches `runs.json`, `page.tsx`, `FindingCard.tsx`; only T9 touches `prReview.json` and `PrDetailHeader.tsx`).
- Single-agent mode: run T1..T16 in number order (the order is a valid topological order).

## Testing strategy
| Package | New / changed tests | Command |
|---|---|---|
| server unit | `multi-agent-contract`, `run-executor-parallel`, `agent-selection`, `multi-agent-helpers`, `multi-agent-grouping`, `multi-agent-routes`; existing `run-executor-*`, `vendor-shared-sync` stay green | `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` |
| server integration | `multi-agent-start.it.test.ts`, `multi-agent.it.test.ts`; `reviews.it.test.ts` unchanged and green | Colima env + `pnpm exec vitest run .it.test` (see T15) |
| client | `multi-agent.test.tsx` (hooks), moved drawer/button tests, `AgentPicker`, `ConfigureRun`, `AgentColumns`, `AgentTabs`, `DisagreeBlock`, `MultiRunResults`, home view | `cd client && pnpm typecheck && pnpm test` |
| browser (manual) | picker on a PR page; Configure run on a freshly synced PR; 3 agents with one missing key (EC-1); reload mid-run and after a server restart (EC-17) | `pnpm dev` in server and client |
| reviewer-core / e2e / agent-runner / mcp-server | not touched | - |

## Risks & mitigations
- R-1 Parallel runs hit provider rate limits more often. Mitigation: limit 3; failures stay isolated per run (T3 test).
- R-2 `queued` relies on the new `started_at`; runs created before the migration have null `started_at` but are never part of a multi-run, so they never show `queued`.
- R-3 Feature B conflicts: `nav.ts`, `modules/index.ts`, `lib/hooks/index.ts`, `migrations/meta/_journal.json` + the `0017` number. A merges first; B regenerates its migration and resolves one-line conflicts (spec merge order).
- R-4 `server/README.md` API map and `client/README.md` route map get stale (new routes). Out of the fan-out ownership list (both features would touch them); update after both merges (follow-up doc task, not in this plan).
- R-5 Grouping by "same category OR title Jaccard" is loose (5 categories), so many overlapping findings will group. It is the spec default (NC-2); the threshold is one constant to tune after the measurement.
- R-6 SSE connections: up to 5 per results page (NF-3, browser limit ~6); the PR page `RunStatus` may hold more if the user has both pages open. Accepted by the spec limit (NC-4).
- R-7 T2 migration generation can be blocked by the implementer guard; the main session runs `pnpm db:generate` then.
- R-8 Measurement costs real money (T16); manual, user-approved.

## Traceability
| AC | Tasks | Tests |
|---|---|---|
| AC-1 | T9 | `AgentPicker.test.tsx` lists agents + disabled label |
| AC-2 | T9 | `AgentPicker.test.tsx` disabled at 0, "(N)" label |
| AC-3 | T4, T7, T9 | `multi-agent-start.it.test.ts`; `AgentPicker.test.tsx` request body; `multi-agent.test.tsx` |
| AC-4 | T9, T10 | `AgentPicker.test.tsx` configure link; `ConfigureRun.test.tsx` preselect |
| AC-5 | T9 | `AgentPicker.test.tsx` merged warning |
| AC-6 | T10, T14 | `ConfigureRun.test.tsx`; `MultiRunResults/home` sidebar test |
| AC-7 | T5, T6, T10 | `multi-agent-helpers.test.ts` estimate; `multi-agent.it.test.ts` last 10 |
| AC-8 | T5, T10 | estimate `no history -> partial`; `ConfigureRun.test.tsx` |
| AC-9 | T5, T10 | estimate `null cost -> unknown`; `ConfigureRun.test.tsx` "-" |
| AC-10 | T3, T5, T10 | `5 agents, limit 3 -> wave max sum`; `run-executor-parallel.test.ts` |
| AC-11 | T4, T10 | `multi-agent-start.it.test.ts` `diff_not_loaded`; `ConfigureRun.test.tsx` warning |
| AC-12 | T7, T10, T14 | `ConfigureRun.test.tsx` navigation |
| AC-13 | T2, T4 | `multi-agent-start.it.test.ts` one row + 3 links, single runs unlinked |
| AC-14 | T1, T4 | `multi-agent-contract.test.ts`; `multi-agent-start.it.test.ts` old bodies |
| AC-15 | T5, T6 | `multi-agent-helpers.test.ts` status; `multi-agent.it.test.ts` |
| AC-16 | T4 | `agent-selection.test.ts`; `multi-agent-start.it.test.ts` 422, no rows |
| AC-17 | T4, T6 | `multi-agent.it.test.ts` other workspace 404; start with foreign agent 422 |
| AC-18 | T14 | `MultiRunResults.test.tsx` mode persisted |
| AC-19 | T11 | `AgentColumns.test.tsx` header fields |
| AC-20 | T2, T3, T5, T7, T11 | `run-executor-parallel.test.ts`; status derivation; `AgentColumns.test.tsx` queued->running->done |
| AC-21 | T11 | `AgentColumns.test.tsx` live log vs trace log |
| AC-22 | T8, T11 | `TraceBody.test.tsx` dropped findings; `AgentColumns.test.tsx` trace link |
| AC-23 | T3, T11 | `run-executor-parallel.test.ts` isolation; `AgentColumns.test.tsx` failed column |
| AC-24 | T2, T5, T6, T11 | `multi-agent.it.test.ts` run_deleted; `AgentColumns.test.tsx` |
| AC-25 | T6, T11, T14 | `AgentColumns.test.tsx` no EventSource when finished |
| AC-26 | T12 | `AgentTabs.test.tsx` tabs + list + detail |
| AC-27 | T12 | `FindingDetail` test fields, "No suggested fix" |
| AC-28 | T7, T12 | `AgentTabs.test.tsx` accept call + state |
| AC-29 | T8, T12 | `TurnIntoEvalButton.test.tsx` (moved); `AgentTabs.test.tsx` disabled state |
| AC-30 | T12 | `AgentTabs.test.tsx` Learn disabled, no request |
| AC-31 | T12 | `AgentTabs.test.tsx` failed tab |
| AC-32 | T5, T6 | `multi-agent-grouping.test.ts` overlap, chain, deterministic |
| AC-33 | T5 | `members deep-equal the input findings` |
| AC-34 | T5, T13 | `same agent duplicates -> count 2`; `DisagreeBlock.test.tsx` cells |
| AC-35 | T5, T13 | `failed agent -> no_result`; `DisagreeBlock.test.tsx` |
| AC-36 | T5, T13 | conflict tests (did-not-flag, severities) |
| AC-37 | T13 | `DisagreeBlock.test.tsx` toggle + empty state |
| AC-38 | T13 | `DisagreeBlock.test.tsx` members + "at least two agents" |
| AC-39 | T1, T5, T6 | `multi-agent-contract.test.ts`; `multi-agent.it.test.ts` six fields |
| AC-40 | T5, T6, T12 | `multi-agent.it.test.ts` deleted agent -> null; UI "deleted agent" |
| AC-41 | T1, T15 | contract doc comment; `vendor-shared-sync.test.ts`; boundary check |
| AC-42 | T6, T7, T14 | home view test with latest |
| AC-43 | T14 | home view test without latest |
| AC-44 | T9 | `AgentPicker.test.tsx` latest link |
| AC-45 | T16 | `measurement.md` numbers match DB |
| AC-46 | T16 | `measurement.md` factors + repeats |

## Red-flags check
- DAG ok: every `Depends-on` points to a lower task id; no cycles.
- Owned paths disjoint inside each parallel group (see Parallel groups).
- Every AC covered: AC-1..AC-46 all appear in Traceability (46/46).
- Do-not-touch respected: migrations only generated (T2); no lock file change (p-queue already present); no `.env`/`server/clones/`; vendor contract = one new file + one additive field, both copies in one task (T1) with the sync test; no edit to `reviewer-core/`, `agent-runner/`, `ci` code, `schema/ci.ts`.
- SHARED files touched with one line each: `server/src/modules/index.ts` (T6), `client/src/lib/hooks/index.ts` (T7), `client/src/vendor/ui/nav.ts` (T14); `client/src/lib/api.ts` and the shared barrels not touched.
- Files A edits that the spec's ownership list does not name explicitly (implied by "the additive change to the review start route" and NC-1): `reviews/service.ts`, `reviews/repository.ts`, `reviews/repository/run.repo.ts`, new `reviews/agent-selection.ts`; and `client/messages/en/runs.json` (T8, for the trace drawer). Feature B's spec does not touch any of them.
