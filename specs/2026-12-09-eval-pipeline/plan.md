# Eval Pipeline - Implementation Plan
Spec: specs/2026-12-09-eval-pipeline/spec.md (status approved, AC-1..AC-73 + AC-33a = 74 AC; AC-18 as fixed after review: drafts never bump the dataset version)
Branch: `hw/l06-eval-pipeline` · Execution mode: **multi-agent** (parallel implementers per group). Every task carries its own tests inside its Owned paths. Requirements are the spec's AC ids; they are not copied here so they cannot drift.
Revision 2 (2026-12-09): cross-model review `specs/2026-12-09-eval-pipeline/cross-model-review.md` (GPT-6.2 Sol, "rework") + main-session decisions applied.

## Rev 2 - changes after cross-model review
| # | Blocking issue | What changed |
|---|---|---|
| 1 | Snapshot read across separate queries | Run start = ONE `REPEATABLE READ` transaction: lock the owner's `eval_datasets` row, read cases + dataset version + agent row/version + linked skills/bodies through the same `tx`, insert `queued`, commit, THEN schedule (T5 `lockOwner`/`snapshotForRun`, T8). Only the named active-run index maps to 409, looked up after the failed tx; winner already finished -> retry once. Serialization failure (40001) -> retry up to 3. Postgres race test in `eval-concurrency.it.test.ts` (T10). |
| 2 | Case writes / draft bumps / double confirm | AC-18 fixed: only active create/edit/delete and draft->active confirm bump. Every case write locks the owner counter row (`SELECT ... FOR UPDATE`) before cap check + write + bump. Confirm = `UPDATE ... WHERE status='draft' RETURNING`; 0 rows = no-op, no bump. Name / source unique violations -> readable 422 (T5, T7). Tests: unit transitions + Postgres double confirm and concurrent creates at the 200 cap (T10). |
| 3 | Stale preview paired with new provenance | Draft carries `source.head_sha` + `source.decision`; save sends `preview_head_sha` + `preview_decision`; server re-reads the finding, checks it belongs to the route's agent + workspace, and answers 409 "PR changed, regenerate the preview" on mismatch. A diff that differs from the server-rebuilt one is stored with `source.edited = true`. AC-10 checks run again on the saved diff (T1, T7, T13, T19). |
| 4 | Timeout does not stop the execution | No abort support in adapters/reviewer-core (`adapters.ts:74` has only `deadlineMs`; `reviewPullRequest` takes no signal) and no reviewer-core change: on timeout the execution is stored `error: "timeout"`, the `checkCancelled` hook (`reviewer-core/src/review/run.ts:100`) throws to stop further chunk calls, and the executor AWAITS the underlying promise (result discarded) before the next trial/case. Errors pass `safeErrorMessage` (keys masked, no diff/PR text, <= 200 chars) before log or store. Reaper awaited in `app.ts` before modules register. Single instance documented (T4, T8, T10). |
| 5 | Legacy table data + owner integrity | No data dropped: 0013 is a NEW custom migration that copies `eval_runs` into `eval_runs_legacy` (kept, unused); 0014 generated drops `eval_runs`; 0015 generated creates the new tables. CHECK constraints tie `owner_kind` to exactly one of `agent_id`/`skill_id` and `owner_id` to it. Results are read only through a workspace-scoped run join. Foreign-id tests for run detail/compare/promote, subset case ids, host agent; both cascades (T2, T5, T9, T10). |
| 6 | Scoring could pass with macro-averaging | Micro-averaging stated as sums; one `caseOutcome` rollup (error > fail > pass, pass only if all trials pass) used by rows, detail and compare; run cost null if any execution cost is null; new fixtures listed in T3. Timing assertion moved to a bench file outside `verify:l06`. |
| 7 | Queries / polling / cache / skill host / typed key error | Separate repository queries: bounded history, trend (range, projected columns), previous comparable, latest full, active runs; list/trend never select `frozen_cases`/`config` (denormalised `model`, `provider`, `prompt_version_label` columns). Dashboard recents = agent runs only. Polling via `GET /eval-runs/active`. Client keys start with `["eval", WORKSPACE_KEY]`. `hostAgentId` on every skill start path (row Run, Run all, Run case, Run on save). Missing key -> `MissingKeyError` (422, code `missing_api_key`) = a skip reason. |
| non-blocking | | DB-backed Promote assertions (T10); prompt diff bounded to 2 000 lines/side + focus-return tests (T15); T11 keys and T12 hook names frozen below. |

## Recommendations (advice only)
1. **One NEW contract file** `contracts/eval-pipeline.ts`, identical in both copies. `knowledge.ts` and `eval-ci.ts` are in `ALLOWED_DRIFT` (`server/test/vendor-shared-sync.test.ts:21-22`) and differ today; do not edit them. The new file imports `EvalCase`, `EvalOwnerKind`, `Provider`, `ReviewStrategy` from `./knowledge.js`, `EvalTrendPoint` from `./eval-ci.js`, `Severity`, `FindingCategory` from `./findings.js` (all exported in both copies). Import it as `@devdigest/shared/contracts/eval-pipeline.js`; do not edit `vendor/shared/index.ts`.
2. **No reviewer-core change.** `reviewPullRequest` returns kept findings, `dropped[]`, `costUsd` (`reviewer-core/src/review/run.ts:103-121`), wraps `prDescription` as untrusted, omits repo map / callers / intent / project docs when not passed (`server/src/modules/reviews/run-executor.ts:221-251`). Skill sections are rebuilt with `activeSkillSections` (`reviews/helpers.ts:107`) from frozen `{name, version, body}`.
3. **Reuse:** `ReviewRepository.findingContext` (`reviews/repository.ts:115`), `getPrFiles` (`:39`); the `diffFromPrFiles` text assembly (`reviews/diff-loader.ts:33-44`); `AgentsService.update` for Promote (version + `agent_versions` only on a config change, `agents/repository.ts:112-146`); `SkillsService.restore` (`skills/service.ts:118`); `isUniqueViolation` (`platform/db-errors.ts:15`); `@devdigest/ui` charts and `recharts` (already a dependency).
4. **Onion rule for the diff parser:** `src/platform/diff.ts` re-exports the pure `parseUnifiedDiff` (`adapters/git/diff-parser.ts`), so the module never imports adapters.
5. **Single workspace today:** `getContext` returns the default workspace (`modules/_shared/context.ts:11-22`); the client has no workspace id, so `WORKSPACE_KEY = "local"` is a constant prefix to replace when workspaces arrive.

## Overview
New server module `eval` stores cases (from a finding or by hand), freezes a run (cases + agent/skill config + dataset version) in one transaction, executes each case x trial sequentially through `reviewPullRequest` with frozen inputs only, scores with a pure function, and serves history, compare, overview, dashboard, active runs and promote. The client adds a shared Case Editor, run history/detail/compare components, Evals tabs in the agent and skill editors, a FindingCard action and two pages. `pnpm verify:l06` proves scoring, snapshot isolation and contract sync with no model and no Docker.

## Affected modules & contracts
| Package | Files |
|---|---|
| shared contract (both copies, identical) | `server/src/vendor/shared/contracts/eval-pipeline.ts` (new), `client/src/vendor/shared/contracts/eval-pipeline.ts` (new) |
| server db | `src/db/schema/eval.ts`, `src/db/schema.ts`, migrations `0013_eval_runs_legacy.sql` (new, custom), `0014_*.sql`, `0015_*.sql` (new, generated) + `meta/` |
| server platform | `src/platform/diff.ts` (new), `src/platform/errors.ts` (+`ConflictError` 409, `MissingKeyError` 422), `src/app.ts` (awaited boot reaper) |
| server module (new) | `src/modules/eval/{constants,scoring,diff,validation,redact,helpers,repository,case-service,run-service,executor,query-service,routes}.ts`; `src/modules/index.ts` |
| server misc | `server/package.json` (`verify:l06`), `server/README.md` (API map, limitations L1-L11, single-instance + timeout notes) |
| client | `src/lib/hooks/eval.ts` (new) + `index.ts`; `src/components/{eval-case-editor,eval-run-history,eval-run-detail,eval-metrics,eval-compare,eval-cases-panel}/` (new); `src/app/evals/` (new); AgentEditor, SkillEditor, FindingCard; `src/vendor/ui/nav.ts`; `messages/en/eval.json`, `messages/en/skills.json` |
| docs | `docs/demos/lab-l06-evals.md` (+ compare screenshot) |

Contract file `eval-pipeline.ts` = every shape from spec "Contract shapes" with the spec names, plus (additive, planner's call):
- `EvalCaseSource` += `edited: boolean` (default false; true when the saved diff differs from the server-built one);
- `EvalRunTrendPoint = EvalTrendPoint.extend({ run_id, model, prompt_version_label, dataset_version, trials, grounding_pass_rate, recall, precision, citation_accuracy: number|null })`;
- `EvalCaseSaveInput = { name; diff (<= 200 000); pr_meta { title; body <= 10 000 }; expected: EvalExpectedOutput; notes: string|null; finding_id?: uuid; preview_head_sha?: string; preview_decision?: 'accepted'|'dismissed'; confirm?: boolean }`;
- `EvalCaseDraftResponse = { existing_case: EvalCaseDetail|null; draft: EvalCaseDraft|null }`;
- `EvalAlert = { metric: 'recall'|'precision'|'grounding_pass_rate'; drop: number; prompt_version_label: string }`;
- `EvalOwnerOverview = { owner_kind; owner_id; owner_name; cases_total; cases_active; dataset_version; latest_full: EvalRunSummary|null; previous_comparable: EvalRunSummary|null; deltas {recall, precision, grounding_pass_rate: number|null}; alerts: EvalAlert[]; active_run: EvalRunSummary|null; trend: EvalRunTrendPoint[]; history: EvalRunSummary[] (newest 50) }`;
- `EvalCompareView = EvalCompare.extend({ is_current: { base: boolean; head: boolean } })`;
- `EvalDashboardAgentRow = { agent_id; name; model; enabled; cases_active; last_full: EvalRunSummary|null; recall_trend: (number|null)[] }`, `EvalWorkspaceDashboard = { cases_total; agents: EvalDashboardAgentRow[]; recent_runs: EvalRunSummary[] (agent runs only, 20) }`;
- `EvalSkipReason = enum('no_active_cases','missing_api_key','run_active')`; `EvalPromoteResult = { owner_kind; owner_id; new_version: number }`.

API surface (workspace-scoped; other-workspace id = 404; 422 `validation_error` / `missing_api_key` / `no_active_cases`; 409 `conflict`):
| Method + path | Body / query | 200 |
|---|---|---|
| `GET` / `POST /agents/:id/eval-cases`, `GET` / `POST /skills/:id/eval-cases` | `EvalCaseSaveInput` | `EvalCaseDetail[]` / `EvalCaseDetail` (201) |
| `GET` / `PUT` / `DELETE /eval-cases/:id`, `POST /eval-cases/:id/confirm` | `EvalCaseSaveInput` (PUT) | `EvalCaseDetail` / 204 |
| `GET /findings/:id/eval-draft` | - | `EvalCaseDraftResponse` |
| `POST /agents/:id/eval-runs` (HW) · `POST /skills/:id/eval-runs` | `EvalRunCreateInput` (`host_agent_id` required for skills) | `EvalRunSummary` (202) |
| `GET /eval-runs/active` | - | `EvalRunSummary[]` (queued/running, all owners) |
| `GET /eval-runs/:id` · `GET /eval-runs/compare?base=&head=` · `POST /eval-runs/:id/promote` | - | `EvalRunDetail` / `EvalCompareView` / `EvalPromoteResult` |
| `GET /agents/:id/eval-overview?days=7\|30\|90\|all` · `GET /skills/:id/eval-overview` | default 30 | `EvalOwnerOverview` |
| `GET /eval-dashboard` | - | `EvalWorkspaceDashboard` |

## Architecture
DB (T2):
- `eval_cases` += `status` (`draft|active`, default `active`), `source` jsonb, `source_finding_id` uuid (partial unique where not null, no FK - EC-6), `agent_id` -> agents cascade, `skill_id` -> skills cascade, `created_at`, `updated_at`; unique `(workspace_id, owner_kind, owner_id, name)`.
- `eval_datasets (workspace_id, owner_kind, owner_id) pk, version int default 0, agent_id/skill_id FKs cascade` = the per-owner lock row + counter.
- `eval_runs` (new, run-level): `workspace_id, owner_kind, owner_id, agent_id, skill_id, status, scope, trials, dataset_version, case_ids jsonb, model, provider, prompt_version_label, frozen_cases jsonb, config jsonb, metrics jsonb, cost_usd, duration_ms, started_at, finished_at, error`; partial unique index `eval_runs_one_active_per_owner (owner_kind, owner_id) WHERE status IN ('queued','running')`; index `(workspace_id, owner_kind, owner_id, started_at desc)`.
- `eval_run_results (run_id -> eval_runs cascade, case_id uuid no FK, case_name, trial, findings, expectations, dropped, recall, precision, grounding_pass_rate, pass, outcome, cost_usd, duration_ms, error)`, unique `(run_id, case_id, trial)`.
- CHECK on `eval_cases`, `eval_datasets`, `eval_runs`: `(owner_kind='agent' AND agent_id IS NOT NULL AND skill_id IS NULL AND owner_id=agent_id) OR (owner_kind='skill' AND skill_id IS NOT NULL AND agent_id IS NULL AND owner_id=skill_id)`. Workspace agreement of the owner is checked in the services (owner loaded with `workspaceId`), tested in T10.
- `eval_runs_legacy`: copy of the template table and its rows; not in the Drizzle schema (generate diffs only schema vs snapshot, so it is ignored).

```mermaid
flowchart LR
  UI[client hooks/eval.ts] -->|HTTP| R[eval/routes.ts]
  R --> CS[case-service]
  R --> RS[run-service]
  R --> QS[query-service]
  CS --> V[validation + diff pure]
  CS --> RR[container.reviewRepo findingContext, getPrFiles]
  RS -->|one RR tx: lock owner, snapshot, insert queued| REPO[eval/repository.ts]
  RS -->|after commit, sequential| EX[executor]
  EX --> RC[reviewer-core reviewPullRequest + grounding gate]
  EX --> SC[scoring pure]
  QS --> H[helpers pure]
  QS -->|promote| AS[AgentsService.update / SkillsService.restore]
  CS & QS --> REPO
```
Rings: contracts + `constants/scoring/diff/validation/redact/helpers` are pure; services are application (DB via `EvalRepository`, ports via `Container`, collaborators injectable for unit fakes, pattern `run-executor.ts:48-54`); `repository.ts` infra; `routes.ts` delivery.

Run start (`EvalRunService.start`): load owner in ws (404; skill: `host_agent_id` must be an agent of this ws linked to the skill, else 422 "Link this skill to an agent first") -> `await container.llm(provider)`; `ConfigError` -> `MissingKeyError` "No API key for <provider>. Add it in Settings." (no row, no model call) -> `db.transaction(RR)`: `lockOwner` (upsert + `FOR UPDATE`), `snapshotForRun` (active cases or the given ids - each must be an active case of this owner, else 422; none -> 422 `no_active_cases`; `cases x trials > 100` -> 422; dataset version; agent row + version + linked enabled skills with bodies, or host agent + skill under test), insert `queued` -> commit -> schedule `execute(runId)` (injectable scheduler). Errors: 40001 -> retry (max 3); unique violation on `eval_runs_one_active_per_owner` only -> outside the tx read the active run -> 409 `{ run_id }`, none found -> retry once.
Execute: read ONLY the run row; `running`; for each case, for each trial, sequentially: `reviewPullRequest(frozen inputs, task: EVAL_TASK_LINE, prDescription: title + body, checkCancelled: throws when timed out)`; `Promise.race` with 120 s; on timeout store `error: "timeout"` and `await` the original promise (discard) before moving on; score; insert result. End: `aggregateRun` -> `done|partial|failed`. Logs/stored errors only via `safeErrorMessage`; logs carry ids, sizes, counts, metrics, model, cost.

## Tasks

### T1 Shared contracts `eval-pipeline.ts` (both copies)
- Action: Write the contract file (shapes above; trials 1..5, lines >= 1, diff <= 200 000, body <= 10 000, `edited` default false). Copy byte-identical to the client. Contract test.
- Package / Type: server + client / backend
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/eval-pipeline.ts` (new), `client/src/vendor/shared/contracts/eval-pipeline.ts` (new), `server/test/eval-contract.test.ts` (new)
- Covers: AC-64, AC-68(f), AC-8, AC-40, AC-41 (shapes)
- Depends-on: -
- Acceptance: parses a valid `EvalRunDetail` fixture; rejects `trials: 6`, `start_line: 0`, a 200 001-char diff - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/eval-contract.test.ts test/vendor-shared-sync.test.ts && cd ../client && pnpm typecheck && cd ../reviewer-core && npm run typecheck`
- Gotchas: do not touch `knowledge.ts` / `eval-ci.ts`. Client value imports need the webpack `.js` alias (client INSIGHTS 2026-12-02).

### T2 DB schema + migrations (no data loss)
- Action: (a) `pnpm exec drizzle-kit generate --custom --name eval_runs_legacy` -> fill the NEW empty file with `CREATE TABLE "eval_runs_legacy" (LIKE "eval_runs" INCLUDING ALL); INSERT INTO "eval_runs_legacy" SELECT * FROM "eval_runs";`. (b) Remove `evalRuns` from `schema/eval.ts` and `schema.ts`, add the new `eval_cases` columns + CHECK -> `pnpm db:generate` (0014: DROP `eval_runs`, ALTER `eval_cases`; no prompt: only drops + column adds). (c) Add `evalRuns` (run-level), `evalRunResults`, `evalDatasets` with CHECKs and indexes -> `pnpm db:generate` (0015: CREATE only). Export the new tables in `schema.ts`. Read the generated SQL.
- Package / Type: server / backend
- Skills: drizzle-orm-patterns
- Owned paths: `server/src/db/schema/eval.ts`, `server/src/db/schema.ts`, `server/src/db/migrations/0013_eval_runs_legacy.sql` (new), `0014_*.sql` (new), `0015_*.sql` (new), `server/src/db/migrations/meta/*` (generated additions only)
- Covers: AC-63, AC-66 (cascades), AC-9 (unique source), AC-33 (active index), AC-40, AC-41 (columns)
- Depends-on: -
- Acceptance: no existing `.sql` modified; `pnpm typecheck` green; migrations + legacy copy + CHECK rejection proven in T10 IT - verify with `cd server && pnpm typecheck && git status --porcelain src/db/migrations`
- Gotchas: never edit existing or generated SQL; the custom file is the only hand-written one. If any `generate` prompts, stop and report. Unique-violation code is on `err.cause` (server INSIGHTS 2026-12-02); name the active index `eval_runs_one_active_per_owner` exactly (T8 matches it).

### T3 Pure scoring
- Action: `scoring.ts`: `normalizePath`, `rangesOverlap`, `scoreExecution` (AC-35..38: labels, matched ids, hits, per-execution recall/precision/grounding, pass; errored = all `must_find` missed, no precision effect, fail), `caseOutcome(trials)` (error > fail > pass; pass only if all trials pass), `aggregateRun(executions)` micro-averaged: recall = sum found / sum must_find; precision = sum TP / sum (TP + FP); grounding = sum kept / sum (kept + dropped); invalid = sum dropped; tp/fp/missed/unlabeled = sums; cases passed via `caseOutcome`; zero denominator -> null; cost = sum, null if any execution cost is null. Zero imports beyond contract types.
- Package / Type: server / core
- Skills: typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/scoring.ts` (new), `server/test/eval-scoring.test.ts` (new), `server/test/eval-scoring.bench.ts` (new)
- Covers: AC-34..AC-39, AC-31 (scoring part), AC-29 (trial rollup), AC-40 (cost rule), AC-68(a)(b)(c)(d)
- Depends-on: T1
- Acceptance: tests (exact counts + nulls asserted) `found on same file + overlapping lines`, `not found on other file / adjacent lines`, `./ and / prefixes`, `must_not_flag hit lowers precision`, `unlabeled ignored unless strict`, `zero findings -> grounding null`, `unequal denominators: micro != macro average`, `mixed errored and ok executions`, `two findings on one must_find = 2 TP, found once`, `all citations dropped -> grounding 0, recall 0`, `one finding spanning a must_find and a must_not_flag = TP and execution fails`, `caseOutcome error > fail > pass`, `cost null when one execution cost is null`, `no LLM: MockLLMProvider prototype spies stay 0 and scoring.ts imports no container/adapters/llm`. NF-1 timing only in the bench file - verify with `cd server && pnpm exec vitest run test/eval-scoring.test.ts && pnpm typecheck && pnpm exec vitest bench --run test/eval-scoring.bench.ts`

### T4 Pure case helpers, redaction, error types
- Action: `platform/diff.ts` re-export. `errors.ts` += `ConflictError` (409, `conflict`, details) and `MissingKeyError` (422, `missing_api_key`, `{ provider }`). `constants.ts`: limits (NF-3/4/5), messages (`ACCEPT_OR_DISMISS_FIRST`, `NO_FILES_MESSAGE`, `DIFF_REDUCED(file)`, `STALE_PREVIEW = 'PR changed, regenerate the preview'`, `EVAL_TASK_LINE`), `EXECUTION_TIMEOUT_MS = 120_000`. `diff.ts`: `diffTextFromPrFiles`, `reduceToFile`, `newSideLines`, `filesInDiff`. `validation.ts`: `validateCase(input)` (every AC-16 reason), `expectationOutsideDiff` (AC-10), `caseNameFromTitle` (kebab, <= 60). `redact.ts`: `safeErrorMessage(err, untrusted: string[])` masks key patterns (`sk-...`, `Bearer ...`, `api_key=...`), drops lines that occur in the given untrusted texts, first line only, <= 200 chars.
- Package / Type: server / core
- Skills: typescript-expert, security, unit-testing
- Owned paths: `server/src/platform/diff.ts` (new), `server/src/platform/errors.ts`, `server/src/modules/eval/{constants,diff,validation,redact}.ts` (new), `server/test/eval-validation.test.ts` (new), `server/test/eval-redact.test.ts` (new)
- Covers: AC-16, AC-10, AC-7, AC-6 (assembly), AC-3 (name), AC-73 (redaction), AC-32 (typed error)
- Depends-on: T1
- Acceptance: one test per AC-16 reason; `name kebab <= 60`; `diff > 200 000 reduced to the finding file`; `safeErrorMessage masks sk-live key and removes a diff line`; `MissingKeyError is 422 missing_api_key` - verify with `cd server && pnpm exec vitest run test/eval-validation.test.ts test/eval-redact.test.ts && pnpm typecheck`

### T5 Eval repository
- Action: `EvalRepository(db)`, every method scoped by `workspaceId`, optional `exec` (tx):
  - owner/lock: `lockOwner(tx, ws, owner)` (insert counter row on conflict do nothing, then `SELECT ... FOR UPDATE`, returns version), `bumpDatasetVersion(tx, ...)`;
  - cases: list by owner, get, insert, update, delete, `confirmDraft(tx, ws, id)` (`UPDATE ... WHERE status='draft' RETURNING`), `countByOwner`, `getBySourceFinding`, `lastResultPerCase(ws, owner)`;
  - snapshot: `snapshotForRun(tx, ws, owner, caseIds?, hostAgentId?)` = cases + agent row + `agent_versions` version + linked enabled skills with bodies (same join as `agents/repository.ts:192-201`) or host agent + skill row, all through `tx`;
  - runs: insert, `setStatus`, `finish`, `failInterrupted()`, `getRun` (detail), `listHistory(ws, owner, limit 50)`, `listTrend(ws, owner, since)` (full, done/partial), `latestFull`, `previousComparable(ws, owner, datasetVersion, before)`, `listActive(ws)`, `recentAgentRuns(ws, 20)`, `dashboardAgentRows(ws)` (last full + last 10 full recalls per agent). List/trend/dashboard project summary columns + `metrics`, never `frozen_cases`/`config`;
  - results: insert, `listByRun(ws, runId)` (joins the workspace-scoped run).
- Package / Type: server / backend
- Skills: drizzle-orm-patterns, onion-architecture
- Owned paths: `server/src/modules/eval/repository.ts` (new)
- Covers: AC-65, AC-18 (counter + lock), AC-25 (tx snapshot), AC-33a (bulk fail), AC-49/AC-52/AC-55/AC-56 (queries), NF-6
- Depends-on: T1, T2
- Acceptance: typecheck; behaviour proven by T10 IT tests - verify with `cd server && pnpm typecheck`
- Gotchas: no business rules (no status defaults, no 409/422 decisions).

### T6 Pure run/query helpers
- Action: `helpers.ts`: `toCaseDetail`, `toRunSummary`, `toRunDetail`; `promptVersionLabel` (`v<N>` / `skill v<N>`); `freezeConfig`; `configEqualsCurrent` (AC-48); `buildCompare` (order by start, deltas, case changes from `caseOutcome` incl. added/removed, config changes incl. skill versions, prompts or skill bodies; `same_case_set` = same dataset version AND same case ids); `buildOverview(latestFull, previousComparable, trend, history, active)` (deltas, alerts >= 0.02 drop); `caseLastResult` (uses `caseOutcome`).
- Package / Type: server / core
- Skills: typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/helpers.ts` (new), `server/test/eval-helpers.test.ts` (new)
- Covers: AC-22, AC-25 (freeze shape), AC-45, AC-46, AC-48, AC-49, AC-52, AC-61, AC-15, AC-23
- Depends-on: T1, T2, T3
- Acceptance: tests `compare orders older -> newer`, `different dataset version -> same_case_set false`, `case change uses error > fail > pass`, `alert at 0.02, none at 0.019`, `skill label "skill v3"`, `configEqualsCurrent` - verify with `cd server && pnpm exec vitest run test/eval-helpers.test.ts && pnpm typecheck`

### T7 Case service
- Action: `EvalCaseService(container, repo?)`:
  - `draftFromFinding(ws, findingId)`: `findingContext`; `review.workspaceId !== ws` -> 404; no decision -> 422; existing -> `{ existing_case }`; owner = `review.agentId` (missing -> 404); diff + AC-7 fallback + warnings (no files, AC-10); source with `head_sha` = current PR head, `decision`, `edited: false`.
  - `create(ws, owner, input)`: validate (422 with reasons, AC-10 recomputed on the given diff); in ONE tx: `lockOwner` -> cap 200 -> name check -> insert -> bump only if the case is `active`. Finding-based: re-read the finding; must belong to ws AND `review.agentId === owner.id` (else 404); `preview_head_sha`/`preview_decision` != current -> `ConflictError(STALE_PREVIEW)`; source rebuilt on the server; `edited = diff !== server-built diff`; status `draft` for a dismissed source unless `confirm`. Unique violations (name, source) -> 422 readable.
  - `update`: lock; keeps source (sets `edited` when the diff changes); bump only if active. `confirm`: lock; `confirmDraft`; 0 rows -> return case unchanged, no bump. `delete`: lock; bump only if it was active. `list`, `get` with `last_result`.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/case-service.ts` (new), `server/test/eval-case-service.test.ts` (new)
- Covers: AC-2, AC-3..AC-10, AC-15, AC-16, AC-17, AC-18, AC-19, AC-23, AC-65
- Depends-on: T4, T5, T6
- Acceptance: unit tests with in-memory fakes: `pr_files changed after create -> case diff unchanged`, `head moved between preview and save -> 409`, `decision changed between preview and save -> 409`, `finding of another agent -> 404`, `edited diff -> source.edited true, outside-range expectation -> 422`, `dismissed -> draft (no bump), confirm -> active (+1), second confirm no-op (no bump)`, `draft edit/delete -> no bump; active create/edit/delete -> +1`, `duplicate finding -> 422`, `open finding -> 422`, `201st case -> 422` - verify with `cd server && pnpm exec vitest run test/eval-case-service.test.ts && pnpm typecheck`

### T8 Run service + executor
- Action: `run-service.ts`: `start` (flow in "Architecture"), `execute`, `reapInterrupted()`. `executor.ts`: one execution with frozen inputs, timeout + await-settle + `checkCancelled`, `scoreExecution`, errors via `safeErrorMessage`. Concurrency 1, trials sequential. Writes only eval tables.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security, unit-testing
- Owned paths: `server/src/modules/eval/run-service.ts` (new), `server/src/modules/eval/executor.ts` (new), `server/test/eval-run-service.test.ts` (new), `server/test/eval-snapshot.test.ts` (new)
- Covers: AC-24..AC-33a, AC-40, AC-41, AC-60, AC-62, AC-68(e), AC-71, AC-73, AC-19, NF-5
- Depends-on: T3, T4, T5, T6
- Acceptance: `eval-snapshot.test.ts` (in-memory repo, test-local gated LLM): edit + delete a case, change prompt and skill body after start -> stored config, frozen cases, result names equal the start state; executor reads nothing but the run row. `eval-run-service.test.ts`: `no key -> MissingKeyError, no insert, LLM not called`; `only drafts -> 422 no_active_cases`; `> 100 executions -> 422`; `foreign or draft case id in subset -> 422`; `foreign host agent / not linked -> 422 or 404`; `active run -> 409 with run_id`; `unique violation on another constraint is not 409`; `one case throws -> partial, must_find missed`; `all throw -> failed`; `timeout: next trial starts only after the first call settles` (LLM double records overlap = 0); `trials 3 -> 3 results/case`; `LLM calls == executions`; `captured prompt: frozen system prompt + skill bodies, diff AND PR title/body inside untrusted wrappers, no repo map/callers/intent/project docs`; `provider error with a key and a diff line -> stored and logged error is redacted`; `executor scheduled only after the insert resolved`; `reapInterrupted` - verify with `cd server && pnpm exec vitest run test/eval-run-service.test.ts test/eval-snapshot.test.ts && pnpm typecheck && cd ../reviewer-core && npm test`
- Gotchas: do NOT edit `src/adapters/mocks.ts` (fixed fixture, `mocks.ts:101-118`); write the LLM doubles in the test. If you must touch `mocks.ts` or `vendor/shared/adapters.ts`, also run reviewer-core tests (L05 retro). Use `db.transaction(fn, { isolationLevel: 'repeatable read' })`; pg 40001 is on `err.cause.code`.

### T9 Query service + promote
- Action: `query-service.ts`: `getRun`, `compare` (both runs in ws else 404; different owners -> 422), `overview(ws, owner, days)` (separate repo queries), `dashboard(ws)`, `listActive(ws)`, `promote(ws, runId)`: agent -> `new AgentsService(container).update(ws, agentId, { provider, model, system_prompt, strategy })`; skill -> `new SkillsService(container).restore(ws, skillId, frozenVersion)`; already current -> 422 "Already current".
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/query-service.ts` (new), `server/test/eval-query-service.test.ts` (new)
- Covers: AC-42, AC-43, AC-45..AC-49, AC-52, AC-55, AC-56, AC-61, AC-62, AC-30 (active list)
- Depends-on: T5, T6
- Acceptance: unit tests with fakes: `promote current config -> 422`, `promote skill run -> restore(frozen version)`, `dashboard: agent with no runs has last_full null`, `recent runs exclude skill runs`, `trend not limited by history size (60 runs)`, `foreign run id in detail/compare/promote -> NotFoundError`, `compare across owners -> 422` - verify with `cd server && pnpm exec vitest run test/eval-query-service.test.ts && pnpm typecheck`

### T10 Routes, wiring, verify:l06, integration tests, README
- Action: `routes.ts` (API table; `/eval-runs/active` and `/eval-runs/compare` before `/eval-runs/:id`; 202 / 201 / 204), register in `modules/index.ts`; in `app.ts` await `new EvalRunService(container).reapInterrupted()` next to `reapStaleRuns` (`app.ts:81-86`, non-fatal try/catch) BEFORE modules register. `package.json`: `"verify:l06": "vitest run test/eval- test/vendor-shared-sync.test.ts"`. IT `eval-pipeline.it.test.ts`: migrations apply; legacy rows copied into `eval_runs_legacy`; CHECK rejects `owner_kind='agent'` with `skill_id`; case + run via routes with a `MockLLMProvider` override -> `done`; `reviews`/`findings`/`agent_runs` counts unchanged; foreign ids (case, run detail, compare, promote, subset case id, host agent) -> 404/422; delete agent and delete skill -> their cases/runs/results gone; reaper; Promote DB assertions (exactly one new `agent_versions` row with the frozen fields, `agent_skills` unchanged, no-op promote = no new version); dashboard/history p95 <= 500 ms on a 500-run fixture. IT `eval-concurrency.it.test.ts`: case write racing a run start (snapshot = either all-before or all-after, dataset version matches the frozen cases), two concurrent starts -> one 202 + one 409, double confirm -> version +1 once, concurrent creates at the 200 cap -> 200 rows. README: API map, limitations L1-L11, single-instance + timeout notes.
- Package / Type: server / backend + docs
- Skills: fastify-best-practices, onion-architecture, unit-testing
- Owned paths: `server/src/modules/eval/routes.ts` (new), `server/src/modules/index.ts`, `server/src/app.ts`, `server/package.json`, `server/README.md`, `server/test/eval-routes.test.ts` (new), `server/test/eval-pipeline.it.test.ts` (new), `server/test/eval-concurrency.it.test.ts` (new)
- Covers: AC-24, AC-16, AC-28, AC-33, AC-33a, AC-47, AC-63, AC-65, AC-66, AC-67, AC-68(f)(g), NF-6
- Depends-on: T7, T8, T9
- Acceptance: `eval-routes.test.ts` (no DB): bad uuid -> 422 on every `:id` route, `trials: 9` -> 422, `/eval-runs/active` not shadowed; `pnpm verify:l06` exits 0 with Docker stopped and no keys, < 60 s - verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm verify:l06`; main session runs `pnpm exec vitest run test/eval-pipeline.it.test.ts test/eval-concurrency.it.test.ts` with Docker (Colima env, server INSIGHTS 2026-11-24) and saves the output for plan-verifier.
- Gotchas: `ValidationError` = 422. The reaper must not break no-DB `buildApp` tests (`brief-routes.test.ts`).

### T11 i18n catalogue (eval.json) - keys frozen
- Action: add these keys (additive, keep existing) with the English text from the spec ACs:
  - `finding.{turnInto, acceptOrDismissFirst}`
  - `caseEditor.{fromFinding, draftBanner, confirmToggle, diffReduced(file), noFiles, outsideDiff, stalePreview, regenerate, sourceLink, sourceGone, editedDiff, strict, runOnSave, notesLabel, statusDraft, statusActive, cancel, lastResult, expectations.{title, add, remove, kind, mustFind, mustNotFlag, file, startLine, endLine, severity, category, note}}`
  - `evalsTab.{runAll, draft, confirm, resultLine(expected, got), emptyLabel, viewDashboard, summaryPassing(passed, total), deleteConfirm, emptyState, hostAgent, noHostAgent}`
  - `runs.{columns.{ranAt, promptVersion, model, dataset, scope, status, recall, precision, grounding, casesPassed, cost}, scope.{full, subset}, status.{queued, running, done, partial, failed}, outcome.{pass, fail, error}, compare, selectHint, none, detail.{title, invalidCitations, trials, duration, expectedVsGot, matched}}`
  - `compare.{title, deltas, caseChanges, configChanges, promptDiff, differentCaseSets, promote(version), promoteSkill(version), alreadyCurrent, promoteConfirm, diffTooLarge, absent}`
  - `trend.{range.{d7, d30, d90, all}, tooltip.{ranAt, model, promptVersion, dataset, cost, trials}, mixedDatasets(versions), boundary, tableCaption}`
  - `alert.regression(metric, points, version)`
  - `dashboard.{agents.{agent, model, version, date, casesPassed, recallTrend}, neverRun, runAllAgents, skipped.{no_active_cases, missing_api_key, run_active}, emptyState}`
- Package / Type: client / ui
- Skills: frontend-architecture
- Owned paths: `client/messages/en/eval.json`
- Covers: AC-2, AC-4, AC-7, AC-46, AC-48, AC-51 (texts); NF-9
- Depends-on: -
- Acceptance: valid JSON, every listed key present, no key removed - verify with `cd client && node -e "JSON.parse(require('fs').readFileSync('messages/en/eval.json','utf8'))" && pnpm test`
- Gotchas: single owner of `eval.json`; UI tasks only read it and report a missing key back.

### T12 Client hooks - names frozen
- Action: `lib/hooks/eval.ts`, keys prefixed `["eval", WORKSPACE_KEY]` (`WORKSPACE_KEY = "local"`, exported):
  `useEvalCases(kind, id)`, `useEvalCase(id)`, `useEvalDraft(findingId, enabled)`, `useSaveEvalCase(kind, id)`, `useUpdateEvalCase()`, `useConfirmEvalCase()`, `useDeleteEvalCase()`, `useStartEvalRun(kind, id)` (variables `{ case_ids?, trials?, host_agent_id? }`; error exposes `code` for skip reasons), `useActiveEvalRuns()` (polls `GET /eval-runs/active` every 2 000 ms while non-empty; when a run leaves the list, invalidate that owner's overview, cases, case details and the dashboard), `useEvalRun(id)` (polls while queued/running), `useEvalOverview(kind, id, days)`, `useEvalCompare(base, head)`, `usePromoteEvalRun()` (invalidates `["agent", id]`, `["agents"]` or the skill keys from `hooks/skills.ts`), `useEvalDashboard()`. Export from `hooks/index.ts`.
- Package / Type: client / ui
- Skills: react-best-practices, frontend-architecture, react-testing-library
- Owned paths: `client/src/lib/hooks/eval.ts` (new), `client/src/lib/hooks/eval.test.tsx` (new), `client/src/lib/hooks/index.ts`
- Covers: AC-30, AC-20/AC-24 (start), AC-47 (refresh), AC-57 (skip codes)
- Depends-on: T1
- Acceptance: tests `active poll stops when empty and invalidates cases + overview of the finished owner`, `start error exposes code missing_api_key`, `keys start with ["eval", "local"]`, `promote invalidates the agent` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/lib/hooks/eval.test.tsx`

### T13 Case Editor (shared modal)
- Action: `components/eval-case-editor/`, props `{ owner, caseId?, draft?, hostAgentId?, onClose }`; modes new / edit / from-finding. Name, Diff / PR meta tabs, expectations editor (file select from the diff), notes, strict, read-only JSON view + valid badge, draft banner + confirm toggle, warnings (reduced, no files, outside diff -> Save disabled, recomputed on every diff edit), "diff edited" note, stale preview 409 -> message + Regenerate (refetch draft), source link / "source no longer available", status, last result, Run case and Run on save (both pass `hostAgentId` for skills), server 422 inline.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-case-editor/**` (new)
- Covers: AC-3, AC-4, AC-5, AC-7, AC-10..AC-15, AC-17, AC-20, AC-72
- Depends-on: T11, T12
- Acceptance: tests `from-finding prefill`, `Draft label`, `editing the diff clears the outside-diff block`, `save sends preview_head_sha and preview_decision`, `409 shows regenerate`, `Run on save sends case_ids and host_agent_id`, `<b> renders literally`, `Esc closes and focus returns to opener` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/eval-case-editor`
- Gotchas: kit `Modal` ignores Esc (client INSIGHTS 2026-12-02): own keydown + focus return. No `Markdown` for diff / PR meta.

### T14 Run history, run detail, metric cards + alert
- Action: unchanged scope: `eval-run-history/` (AC-42 table, subset label, status text, max 2 selected, Compare at exactly 2), `eval-run-detail/` (AC-43 drawer, per-case outcome via the server `outcome`, polite live region), `eval-metrics/` (cards with signed deltas, RegressionAlert). Null -> "-".
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-run-history/**`, `client/src/components/eval-run-detail/**`, `client/src/components/eval-metrics/**` (all new)
- Covers: AC-22, AC-30, AC-42, AC-43, AC-44, AC-52, AC-72, NF-7
- Depends-on: T11, T12
- Acceptance: tests `Compare only at exactly 2`, `third selection blocked`, `null -> -`, `delta has sign`, `alert text` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/eval-run-history src/components/eval-run-detail src/components/eval-metrics`

### T15 Compare + Promote
- Action: as rev 1 (deltas, warning, case/config changes, `+`/`-` prompt or skill-body diff, Promote newer/older, confirm, "Already current") + `lineDiff` bounded: > 2 000 lines per side -> show `compare.diffTooLarge` and both texts side by side instead.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-compare/**` (new)
- Covers: AC-45, AC-46, AC-47, AC-48, AC-61, AC-72, NF-7
- Depends-on: T11, T12
- Acceptance: tests `lineDiff +/-`, `2 001 lines -> too large note`, `warning when same_case_set false`, `Already current disables Promote`, `confirm promotes chosen run`, `<script> as text`, `Esc closes and focus returns to the Compare button` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/eval-compare`

### T16 Eval cases panel (shared)
- Action: as rev 1 (overview cards + alert, summary, rows with status text, result line, label or "empty []", Run / Edit / Delete with confirm, Confirm for drafts, Run all, New case, history + detail + compare, empty state) + prop `hostAgentId?: string` passed to EVERY start (row Run, Run all, Case Editor Run case / Run on save); active state from `useActiveEvalRuns`; typed errors shown by code.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-cases-panel/**` (new)
- Covers: AC-5, AC-11, AC-22, AC-23, AC-52, AC-58, AC-59, AC-60 (host on every path)
- Depends-on: T13, T14, T15
- Acceptance: tests `row: expected 1 finding, got 0`, `strict label empty []`, `draft Confirm`, `delete confirm`, `empty state`, `with hostAgentId: row Run and Run all send host_agent_id`, `missing_api_key shown as text` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/eval-cases-panel`

### T17 Agent editor Evals tab - unchanged from rev 1
- Owned paths: `client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts,helpers.ts,helpers.test.ts,AgentEditor.test.tsx}`, `.../AgentEditor/_components/EvalsTab/**` (new) · Skills: frontend-architecture, react-testing-library · Covers: AC-21, AC-22 · Depends-on: T16
- Action: `evals` in `TABS` (`editor.tabs.evals`), type, `resolveEditorTab`; EvalsTab = panel + "View full dashboard" -> `/evals/agents/<id>`.
- Acceptance: `?tab=evals resolves`, `panel + link render` - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/agents/[id]"`

### T18 Skill editor Evals tab
- Action: `evals` tab (`constants.ts`, `SkillEditor.tsx`, `skills.json` `detail.tabs.evals`); EvalsTab = host agent picker (linked agents; none -> `evalsTab.noHostAgent`, all starts disabled) + panel with `hostAgentId`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-testing-library
- Owned paths: `client/src/app/skills/[id]/_components/SkillEditor/{SkillEditor.tsx,constants.ts,helpers.ts,helpers.test.ts}`, `.../SkillEditor/_components/EvalsTab/**` (new), `client/messages/en/skills.json`
- Covers: AC-59, AC-60, AC-61
- Depends-on: T16
- Acceptance: tests `lists skill cases`, `no linked agent disables every start`, `changing host updates host_agent_id on row Run, Run all and Run on save` - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/skills/[id]"`

### T19 FindingCard "Turn into eval case"
- Action: as rev 1 + on 409 stale preview from save, the editor refetches the draft (handled in T13; T19 passes the draft query).
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/{FindingCard.tsx,FindingCard.test.tsx}`, `.../FindingCard/_components/TurnIntoEvalButton/**` (new) · Skills: frontend-architecture, react-testing-library · Covers: AC-1, AC-2, AC-3, AC-4, AC-9 · Depends-on: T13
- Acceptance: `open finding -> disabled with hint`, `accepted -> editor with must_find`, `existing case -> edit mode` - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/FindingCard"`

### T20 Eval Dashboard page + sidebar item
- Action: as rev 1 (nav item key `eval`, `/evals` page, agents table with Sparkline and "never run", recent agent runs with status, empty state) + "Run all agents" uses `useStartEvalRun` per agent and reports skips by error code (`no_active_cases`, `missing_api_key`, `run_active` for 409); active state from `useActiveEvalRuns`.
- Package / Type: client / ui
- Skills: frontend-architecture, next-best-practices, react-testing-library
- Owned paths: `client/src/vendor/ui/nav.ts`, `client/src/app/evals/page.tsx` (new), `client/src/app/evals/_components/**` (new)
- Covers: AC-54, AC-55, AC-56, AC-57, AC-58
- Depends-on: T12, T14
- Acceptance: tests `never run`, `running run listed with status text`, `run all reports skips by code`, `empty state` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/app/evals/_components`

### T21 Agent dashboard page + trend chart - unchanged from rev 1
- Owned paths: `client/src/app/evals/agents/**` (new) · Skills: frontend-architecture, next-best-practices, react-testing-library · Covers: AC-42, AC-49..AC-53, AC-55 · Depends-on: T12, T14, T15
- Action: thin page -> `AgentEvalDashboardView` (agent picker, range 7/30/90/all default 30, Run eval, cards + alert, `MetricTrendChart` with per-dataset segments, boundary, warning, hover + keyboard tooltip, hidden table, history + detail + compare). Pure `splitByDataset`.
- Acceptance: `mixed versions -> two segments + warning`, `hidden table rows = points`, `focus shows tooltip`, `default 30 days` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/app/evals/agents`

### T22 Live demo, sensitivity test, docs (main session with the user) - unchanged from rev 1
- Owned paths: `docs/demos/lab-l06-evals.md` (new), `docs/demos/l06-compare.png` (new) · Covers: AC-69, AC-70 · Depends-on: T10, T17, T18, T19, T20, T21
- Action: 8+ active Security Reviewer cases via UI (>= 4 `must_find`, >= 2 `must_not_flag`, >= 1 strict clean, >= 3 from real findings); baseline -> changed prompt -> bad prompt on one dataset version; compare screenshot; doc with cases, runs, metrics, cost, `verify:l06` output, video scenario.
- Acceptance: run (3) recall <= run (1) - 0.20; run (2) differs in >= 1 metric; all three in history - verify with `cd server && pnpm verify:l06` + doc numbers vs `GET /agents/<id>/eval-overview?days=all`

## Parallel groups
`[T1, T2, T11] -> [T3, T4, T5, T12] -> [T6, T13, T14, T15] -> [T7, T8, T9] -> [T10, T16, T19, T20, T21] -> [T17, T18] -> [T22]`
(T6 now depends on T3 for `caseOutcome`; client G3 tasks run beside T6. Max 5 at once.) Single-agent mode: same order.

## Testing strategy
- server unit (no Docker, all in `pnpm verify:l06`): `eval-contract`, `eval-scoring`, `eval-validation`, `eval-redact`, `eval-helpers`, `eval-case-service`, `eval-run-service`, `eval-snapshot`, `eval-query-service`, `eval-routes` + `vendor-shared-sync`. The `eval-*.it.test.ts` files also match the filter and self-skip without Docker.
- bench (not in verify): `pnpm exec vitest bench --run test/eval-scoring.bench.ts` (NF-1).
- server integration (main session, Docker): `eval-pipeline.it.test.ts`, `eval-concurrency.it.test.ts`; output saved for plan-verifier.
- reviewer-core: no change; `npm test` in T8 as a guard. client: colocated tests; `pnpm typecheck && pnpm test` at the end.

## Risks & mitigations
- R1 drizzle-kit prompts -> custom copy + drop-only + create-only generations (T2); stop and report if prompted.
- R2 Concurrent starts / writes -> owner row lock + RR tx + active index + retries; proven in `eval-concurrency.it.test.ts`.
- R3 Timeout cannot abort the HTTP call; the executor waits for it to settle before the next trial, so a hung provider delays the run (bounded by the provider SDK's own timeout). Documented in README.
- R4 In-process runs, single API instance assumed (`app.ts:79-80`); the boot reaper would fail another instance's live run. Documented.
- R5 Model non-determinism for AC-70 (2) -> trials 2-3 in the demo.
- R6 Large `frozen_cases` jsonb (cap 100 executions per run); never selected by list queries.
- R7 First client value import of the contract can break only `next dev` -> open `/evals` after T20.
- R8 `eval_runs_legacy` has no FK to `eval_cases` (LIKE does not copy FKs); unused, kept only to preserve data.

## Traceability
| AC | Tasks | Tests |
|---|---|---|
| AC-1, AC-2 | T19, T7, T11 | FindingCard tests; `open finding -> 422` |
| AC-3, AC-4 | T7, T13, T19 | prefill / Draft label |
| AC-5 | T7, T13, T16 | draft/confirm transitions; double confirm (IT) |
| AC-6 | T4, T7 | `pr_files changed after create`; stale preview 409 |
| AC-7 | T4, T7, T13 | reduced diff tests |
| AC-8 | T1, T7 | contract; source rebuilt on server |
| AC-9 | T2, T7, T19 | duplicate -> 422; existing -> edit mode |
| AC-10 | T4, T7, T13 | outside-diff block, recomputed on edit |
| AC-11..AC-15 | T13, T16, T7 | Case Editor tests |
| AC-16 | T4, T7, T10 | one test per reason; route 422 |
| AC-17 | T7, T13 | `source.edited` |
| AC-18 | T5, T7, T10 | version transitions (unit + IT) |
| AC-19 | T7, T8 | snapshot test |
| AC-20 | T13, T12, T16 | Run on save with host |
| AC-21 | T17 | `?tab=evals` |
| AC-22, AC-23 | T6, T14, T16, T17 | deltas, rows |
| AC-24..AC-33a | T8, T10, T2, T5, T12 | run-service, snapshot, concurrency IT |
| AC-34..AC-39 | T3 | `eval-scoring` |
| AC-40, AC-41 | T1, T2, T3, T8 | cost null rule, result fields |
| AC-42..AC-44 | T9, T14, T21 | history / select |
| AC-45..AC-48 | T6, T9, T10, T15 | lineDiff, warning, promote (unit + DB) |
| AC-49..AC-53 | T5, T6, T21, T14 | trend query, chart tests, alert |
| AC-54..AC-58 | T9, T20, T16 | dashboard tests |
| AC-59..AC-62 | T8, T9, T6, T15, T16, T18 | skill tab, host paths, skill promote |
| AC-63 | T2, T10 | migrations + legacy copy (IT) |
| AC-64 | T1 | `vendor-shared-sync` |
| AC-65, AC-66 | T5, T7, T9, T10 | foreign ids, both cascades (IT) |
| AC-67, AC-68 | T10 (+T1, T3, T8) | `pnpm verify:l06` |
| AC-69, AC-70 | T22 | demo doc |
| AC-71, AC-73 | T4, T8 | wrapped prompt; redaction |
| AC-72 | T13, T14, T15 | literal render |

## Red-flags check
- DAG ok: every `Depends-on` points to an earlier group (T6 -> T3 moved T6 to G3).
- Owned paths disjoint per group: G2 `errors.ts` only in T4; G4 three service files; G5 `routes/index/app/package.json` only in T10, `nav.ts` only in T20; `eval.json` only T11; `skills.json` only T18.
- Every AC covered: 74/74.
- Do-not-touch: no existing migration edited (0013 is a NEW custom file, 0014/0015 generated); no data dropped (legacy copy); no lock file change; no `.env`, `server/clones/`; `knowledge.ts`/`eval-ci.ts` untouched; new contract in both copies in T1 with the sync test; `mocks.ts` owned by no task.

## Spec gaps (for spec-creator; not fixed here)
- G1 resolved in the spec (AC-18: drafts never bump).
- G2 Existing `EvalTrendPoint` fields are non-nullable while AC-37/39 allow null -> new `EvalRunTrendPoint`.
- G3 AC-64 assumes identical `knowledge.ts`/`eval-ci.ts` copies; they are allowed-drift files.
- G4 EC-29 outcome not stated in AC-60 -> 422 "Link this skill to an agent first" + Run disabled.
- G5 `source.edited` and the stale-preview 409 are additive contract/behaviour not named in the spec (main-session decision 3).
