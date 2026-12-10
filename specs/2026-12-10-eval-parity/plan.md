# Eval Parity (Callout, Estimate, Run All, Skill With/Without) - Implementation Plan
Spec: specs/2026-12-10-eval-parity/spec.md (status approved 2026-12-10, P-1..P-50, OD-1..OD-19 defaults confirmed; needs the "Spec amendments" below applied before /run-plan)
Branch: `hw/l06-eval-pipeline` · Execution mode: **multi-agent** (parallel implementers per group, max 6 at once); single-agent = same order. Every task carries its own tests inside its Owned paths. Requirements are the spec's P-ids; they are not copied here so they cannot drift.
Base: the shipped Eval Pipeline (`specs/2026-12-09-eval-pipeline/plan.md`, T1-T22).
**Revision 2 (2026-12-10):** cross-model review `specs/2026-12-10-eval-parity/cross-model-review.md` (GPT-6.2 Sol, "Rework", 8 blocking) + main-session decisions applied.

## Review response (rev 2)
| # | Blocking issue | Change |
|---|---|---|
| 1 | Cap checked on a different scope than inserted | Admission is ONE `REPEATABLE READ` transaction in `EvalBatchService.confirm` (T13): insert the batch row, lock every candidate owner (`lockOwner`, fixed order), build each owner's frozen run inputs with the SAME `prepareRun` the single start uses (T10), sum the executions of exactly those inputs, `> 500` -> 422 and the tx rolls back (no batch, no run). Each run insert runs in a savepoint: an active-run unique violation (manual start won the race) marks only that owner `skipped run_active`. 40001 -> retry the whole admission (max 3). IT: case added between plan and confirm pushes 500 -> 501 -> 422, zero rows (T14). |
| 2 | One active batch only in-process | New table `eval_batches` with partial unique index `eval_batches_one_active_per_ws (workspace_id) WHERE status = 'active'`; the batch row is inserted first in the admission tx, so a second confirm (any process) fails on the index -> 409 `{ batch_id }`. No in-process lock. IT: two independent `EvalBatchService` instances confirm concurrently on one DB -> one 202 + one 409 (T14). Reaper unchanged in scope (single-instance local-first, main-session decision). |
| 3 | Report lost after reload / restart | New table `eval_batch_items` stores one row per owner (queued / skipped / error, reason, message, run id, executions, estimate, frozen owner + host names). `GET /eval-batches/current` returns the active batch, else the latest finished or interrupted one. The reaper also sets active batches to `interrupted`. A confirm with zero queued rows stores the batch as `done`, so its id always resolves. IT: reload during a mixed batch; confirm -> reap -> fresh `GET /eval-batches/current` shows `interrupted` with all items (T14). |
| 4 | Runner can stall | `runBatch` (T13) wraps each run in try/catch AND a runner deadline (`executions x (EXECUTION_TIMEOUT_MS + 5 s) + 30 s`, injectable). Deadline or reject -> `finishIfActive(run, failed, "batch deadline exceeded" / redacted error)` and go on; batch -> `done` at the end. `finish` becomes terminal-once (only from queued/running, T8), and `execute` stops at the next case x trial boundary when its run is no longer `running` (T10), so a zombie call cannot overwrite the status or add later results. The zombie provider call itself may still overlap the next run: documented limitation L-P1 (adapters cannot cancel, base R3). Tests: fake `execute` that never settles, fake that rejects (T13). |
| 5 | Polling / invalidation gaps, wrong links | `useCurrentEvalBatch` polls on the dashboard ALWAYS (2 000 ms while active, 5 000 ms otherwise) so a batch started in another tab is discovered. Pure `terminalTransitions(prev, next)` (T7): each run that reaches done/partial/failed invalidates its owner's overview, history, cases, case details, run detail and the dashboard; confirm invalidates active runs, current batch, dashboard and every queued owner's overview/history. Skip `run_active` rows open the shared run-detail drawer for `active_run_id` (T21). Tests: empty -> active discovery, owner refresh on completion. |
| 6 | `no_host_agent` as HTTP error | Main-session decision: typed blocked estimate. `EvalRunEstimate.provider/model` nullable only when `blocking.reason = 'no_host_agent'` (spec amendment SA-1); the endpoint answers 200. Run dialog: Start enabled only when an estimate for the CURRENT inputs (trials, case ids, host) is loaded, `blocking` is null and the request did not fail (T15). Tests: no host, host unlinked while the dialog is open (refetch -> blocked), estimate request error. |
| 7 | Wrong run selectors, live host names | Explicit selectors: client `src/lib/eval-selectors.ts` (T7) `latestFinishedFullPaired(history)` (P-40/P-41), `latestFinishedPaired(history)` (P-42 rows, any scope), both over `overview.history`; server `dashboardSkillRows` returns `last_run` (latest finished, any scope -> ran at + host, P-46) and `last_full_paired` (lift + helped/hurt) (SA-6). Host identity is frozen: new `eval_runs.host_agent_id` + `host_agent_name` written at start; legacy runs: id = `config->>'agent_id'`, name = live agent name or null when deleted (SA-5). Run-all host lookup: `coalesce(host_agent_id, config->>'agent_id')` of the skill's latest run of any status/scope, used only if still linked. Tests: subset-only history, newer subset after a full paired run, legacy run with linked host, renamed host keeps frozen name, deleted host. |
| 8 | Ordering + gates | Estimator is injected at the composition point (`routes.ts`, T14) into `EvalRunService` and `EvalBatchService`; T10 has no dependency on T11. P-26 coverage moved to T13/T14 no-write tests (T5 keeps only the pure cap rule). `verify:l06` selection is fixed by `server/package.json:13` (`vitest run test/eval- test/vendor-shared-sync.test.ts --exclude '**/*.it.test.ts' --exclude '**/*.bench.ts'`): new files are named `test/eval-*.test.ts`, the IT file ends `.it.test.ts`; no script change, proven by `vitest list` in T14. p95 dropped from the gate; replaced by a bounded-query check: a 50-owner plan makes ONE history query and ONE key check per provider (T11 unit), plus timings recorded informally in T23. |

Non-blocking items taken: callout fallback case (older comparable run exists while the newest earlier run has another dataset -> callout base = AC-22 pair, T4/T12); `dataset_changed` keeps "Open compare" (base = newest earlier full run; compare shows the AC-46 different-case-set warning) so P-9 stays literal; P-47 value-unchanged test (seeded rows incl. skill statistics deep-equal before/after, T14); stored estimate = the quote the user saw when the frozen executions equal the quoted executions, else recomputed (SA-2, T10). Focus-trap Tab test: optional in T15/T21.

## Spec amendments (main session applies them to spec.md; the plan assumes them)
- **SA-1 (P-11, P-14, P-15, contract `EvalRunEstimate`)**: `provider: Provider | null; model: string | null` - null only when `blocking.reason = 'no_host_agent'`. P-14: reasons are chosen in the order `no_host_agent > no_active_cases > missing_api_key > run_active > too_many_executions`; the estimate always answers 200 (no 4xx for a blocking reason). P-15: "Start shall be enabled only when an estimate for the current trials, case ids and host is loaded, has no blocking reason and the estimate request did not fail."
- **SA-2 (P-18, P-19, contract `EvalRunCreateInput`)**: `estimate?: { cost_usd: number | null; duration_ms: int | null; executions: int }`. P-18: the run stores the quote as sent when `executions` equals the started run's executions; otherwise (P-19) the server stores an estimate recomputed for the started scope. Run all stores the estimate computed at admission.
- **SA-3 (P-23, P-26, P-27, P-28, P-29, contract `EvalBatch`)**: batch is persisted with per-owner outcome rows. `EvalBatchItem = { owner_kind; owner_id; owner_name; host_agent: { id: string; name: string | null } | null; outcome: 'queued' | 'skipped' | 'error'; reason: EvalBlockReason | null; message: string | null; run_id: string | null; executions: int; estimate: { cost_usd: number | null; duration_ms: int | null } | null }`. `EvalBatch = { batch_id; status: 'active' | 'done' | 'interrupted'; active: boolean; started_at; finished_at: string | null; max_executions: int; total_executions: int; items: EvalBatchItem[]; runs: EvalRunSummary[] }`. P-26: the cap is checked against the frozen inputs of the runs being created, in the same transaction. P-27: the panel shows the active batch, else the latest finished or interrupted batch, also after reload. P-28: one active batch per workspace is enforced by the database. P-29: the reaper also marks the active batch `interrupted`.
- **SA-4 (P-24, NF-5)**: "Each batch run has a runner deadline (executions x (120 s + 5 s) + 30 s); a run that exceeds it or throws is marked `failed` and the batch moves on. Limitation L-P1: the provider call of such a run cannot be cancelled and may overlap the next run."
- **SA-5 (contract `EvalRunSummary.host_agent`)**: `{ id: string; name: string | null }`; the name is frozen at start; legacy runs use the live name, null when the agent is deleted.
- **SA-6 (P-46, contract `EvalWorkspaceDashboard.skills`)**: each item = `{ skill_id; name; cases_active; host_agent_name: string | null (from the latest run, frozen); last_run: EvalRunSummary | null (latest finished, any scope); last_full: EvalRunSummary | null (latest finished full paired run, source of lift and helped/hurt) }`; "never run" only when `last_run` is null.
- **SA-7 (record of planner defaults G3-G5, G8)**: P-12 history runs with null duration are left out of the duration average only; P-38 extra cost per case divides by the run's `cases_total`; Run all uses trials = 1; the per-run execution limit answers 422 with code `too_many_executions` (was `validation_error`).

## Recommendations (advice only)
1. **Edit `contracts/eval-pipeline.ts` in place, additively, in BOTH copies (T1 only).** New fields on existing response shapes are `.optional()` (main-session decision G6; the server always sends them). 25 files build these types in fixtures, so required fields would break typecheck in files owned by other tasks. `eval-pipeline.ts` is not in `ALLOWED_DRIFT` (`server/test/vendor-shared-sync.test.ts:16-22`).
2. **No executor change.** The `without` arm is the frozen config with `skills: []`; `executor.ts:66-69` builds the skill block only from `config.skills`. A pure `armConfig(config, arm)` (T6) is the only place the arms differ.
3. **One preparation path.** `prepareRun(tx, ws, owner, input)` (T10) = snapshot + validation + frozen insert values, used by the single start AND the batch admission, so both freeze, count and validate identically.
4. **Reuse the 409 path for P-25:** a batch run is a normal `queued` run, so `eval_runs_one_active_per_owner` (`schema/eval.ts:111-113`) already blocks a manual start; only the message changes when the winner has a `batch_id` (`run-service.ts:157-161`).
5. **P-42 row effect needs no contract field:** the skill panel reads `case_effects` of the run picked by `latestFinishedPaired` via `useEvalRun(id)` (`client/src/lib/hooks/eval.ts:166`).
6. **Formatting reuse:** `formatCost` / `usdAmount` (`client/src/components/eval-metrics/helpers.ts:24-32`) and `formatDelta` (`:11`).

## Overview
Four additions on top of the Eval Pipeline. (A) A pure `buildCallout` turns the overview pair (latest full run vs previous comparable, AC-22) into one templated sentence + case transitions inside `EvalOwnerOverview`. (B) A read-only estimate endpoint computes executions, cost and duration from stored history and returns typed blocking reasons; the Run dialog shows it and the run stores the quote. (C) Run all = server plan + one admission transaction that persists a batch, its per-owner outcomes and its `queued` runs; a contained sequential runner executes them; the dashboard always shows the current or latest batch. (D) Skill runs execute every case x trial twice (with / without the skill) on the same frozen host config; pure pairing code computes outcomes, effects, paired metrics, lift and arm cost. New pure tests are named `server/test/eval-*.test.ts`, which `pnpm verify:l06` already selects.

## Requirements
P-1..P-50 of the spec (+ SA-1..SA-7), by id. Verify set `[V]`: P-2..P-8, P-10..P-14, P-21..P-23, P-26, P-31, P-33..P-39, P-45, P-48..P-50.

## Affected modules & contracts
| Package | Files |
|---|---|
| shared contract (both copies, identical) | `server/src/vendor/shared/contracts/eval-pipeline.ts`, `client/src/vendor/shared/contracts/eval-pipeline.ts` (additive edit) |
| server db | `src/db/schema/eval.ts`, `src/db/schema.ts` (export new tables); migration `0016_*.sql` + `meta/` (new, generated) |
| server module eval | new pure: `callout.ts`, `estimate.ts`, `pairing.ts`; new services: `estimate-service.ts`, `batch-service.ts`; changed: `constants.ts`, `repository.ts`, `helpers.ts`, `run-service.ts`, `query-service.ts`, `routes.ts` |
| server tests (new) | `eval-callout`, `eval-estimate`, `eval-pairing`, `eval-estimate-service`, `eval-batch-service`, `eval-parity-routes` (`.test.ts`), `eval-parity.it.test.ts` |
| server docs | `server/README.md` (API map, L-P1) |
| client | `src/lib/hooks/eval.ts` + `index.ts`, `src/lib/eval-selectors.ts` (new); new `src/components/eval-callout/`, `src/components/eval-run-dialog/`; changed `eval-run-detail/`, `eval-run-history/`, `eval-compare/`, `eval-cases-panel/`; `src/app/evals/_components/**`; `AgentEvalDashboardView/`; SkillEditor `EvalsTab/`; `messages/en/eval.json` |

Contract additions (T1; spec names + SA-1..SA-6; `?` = `.optional()`):
- new: `EvalCalloutCase`, `EvalCallout`, `EvalEstimateQuery`, `EvalBlockReason`, `EvalRunEstimate` (SA-1), `EvalRunAllPlanRow`, `EvalRunAllPlan`, `EvalRunAllInput` (`confirm: z.literal(true)`), `EvalRunAllResult`, `EvalBatchStatus`, `EvalBatchItem`, `EvalBatch` (SA-3), `EvalSkillEffect`, `EvalArm`, `EvalPairing`, `EvalCaseEffect`, `EvalCompareSkill`, `EvalDashboardSkillRow` (SA-6).
- extended: `EvalOwnerOverview.callout?`; `EvalRunCreateInput.estimate?` (SA-2); `EvalRunSummary.{arms?, batch_id?, estimate?, host_agent?, skill_disabled_at_start?, pairing?}`; `EvalExecutionResult.arm?`; `EvalRunDetail.case_effects?`; `EvalCompare.skill?`; `EvalWorkspaceDashboard.skills?`.
- constant: `EVAL_MAX_BATCH_EXECUTIONS = 500`.

API surface (new; workspace-scoped; foreign id = 404):
| Method + path | Body / query | 200 |
|---|---|---|
| `GET /agents/:id/eval-estimate` · `GET /skills/:id/eval-estimate` | `trials` 1..5 (default 1), `case_ids` comma list, `host_agent_id` (skills; default = resolved host) | `EvalRunEstimate` (blocking reasons in the body, never 4xx for them; bad params 422) |
| `GET /eval-run-all/plan` | - | `EvalRunAllPlan` |
| `POST /eval-run-all` | `EvalRunAllInput` | 202 `EvalRunAllResult`; no flag -> 422; > 500 -> 422 (nothing written); active batch -> 409 `{ batch_id }` |
| `GET /eval-batches/current` | - | `EvalBatch[]` (0..1: active, else latest finished/interrupted) |
| `GET /eval-batches/:id` | - | `EvalBatch` |
Changed: `POST /agents|skills/:id/eval-runs` accepts `estimate`; skill runs are paired; overview carries `callout`; run detail `case_effects`; compare `skill`; dashboard `skills`.

## Architecture
DB (T2, one generated migration `0016_*`):
- `eval_batches (id uuid pk, workspace_id fk cascade, status text enum active|done|interrupted, max_executions int, total_executions int, created_at, finished_at null)`; partial unique `eval_batches_one_active_per_ws (workspace_id) WHERE status = 'active'`; index `(workspace_id, created_at desc)`.
- `eval_batch_items (id, batch_id fk -> eval_batches cascade, position int, owner_kind, owner_id uuid, owner_name text, host_agent_id uuid null, host_agent_name text null, outcome text enum queued|skipped|error, reason text null, message text null, run_id uuid null fk -> eval_runs ON DELETE SET NULL, executions int, estimated_cost_usd double null, estimated_duration_ms int null)`; unique `(batch_id, position)`. No owner FK: the report outlives a deleted owner (frozen names).
- `eval_runs` += `arms int not null default 1`, `batch_id uuid null fk -> eval_batches ON DELETE SET NULL`, `host_agent_id uuid null` (no FK, EC-20), `host_agent_name text null`, `estimated_cost_usd double null`, `estimated_duration_ms int null`, `skill_disabled_at_start boolean not null default false`, `pairing jsonb null`; index `(workspace_id, model, started_at desc)` (estimate history).
- `eval_run_results` += `arm text null` (enum with|without); unique `eval_run_results_run_case_trial_unique` replaced by `eval_run_results_run_case_trial_arm_unique (run_id, case_id, trial, arm) NULLS NOT DISTINCT` (Postgres 16, `docker-compose.yml:5`; drizzle 0.45 `.nullsNotDistinct()`). Legacy rows: `arm` null, `arms` 1 -> "single arm" (P-43).

```mermaid
flowchart LR
  UI[client hooks/eval.ts] -->|HTTP| R[routes.ts: composition, injects estimator]
  R --> QS[query-service: overview+callout, compare+skill, dashboard+skills]
  R --> ES[estimate-service: estimate, plan, forScope]
  R --> BS[batch-service: admission tx, runner, current/get]
  R --> RS[run-service: prepareRun, start, execute paired, reaper]
  BS -->|prepareRun in admission tx| RS
  BS -->|contained runner: execute per run| RS
  RS -.estimator injected.-> ES
  BS -.estimator injected.-> ES
  QS --> CO[callout.ts pure]
  ES --> EM[estimate.ts pure]
  RS --> PA[pairing.ts pure]
  QS --> H[helpers.ts]
  H --> PA
  QS & ES & BS & RS --> REPO[repository.ts]
  RS --> EX[executor.ts unchanged]
```
Rings: `callout/estimate/pairing/helpers/constants` pure (no container, no I/O); services application (repo + ports via `Container`, collaborators injectable as in `run-service.ts:50-60`); `repository.ts` infra; `routes.ts` delivery + composition of the service graph.

Paired execution (T10): per case, per trial: arm `with` (`armConfig(config,'with')` = frozen config with only the skill under test, unchanged from `run-service.ts:229`), then `without` (`skills: []`), each via `runExecution` (120 s each). Before each execution `execute` re-reads the run status and stops if it is not `running`. Results carry `arm`. End: status over all executions (`run-service.ts:319` rule), headline metrics = `aggregateRun(with-arm)` (P-37), `cost_usd` = both arms, null if any null (P-38), `pairing` stored; `finishIfActive` (terminal-once).

Run all admission (T13): `runInTx(REPEATABLE READ)`: insert `eval_batches` (active) -> unique violation on `eval_batches_one_active_per_ws` -> after rollback read the active batch -> 409 `{ batch_id }`. Candidates = `runAllCandidates` (T8) ordered agents by name then skills by name; key presence checked BEFORE the tx once per provider. For each candidate in a savepoint: `prepareRun` (locks owner, snapshot, validation) -> prepared or typed skip/error. Sum prepared executions; `> 500` -> throw 422 (whole tx rolls back). Then per prepared owner, in a savepoint: `insertRun(batch_id, estimate)`; active-run unique violation -> `skipped run_active` (+ id read after commit). Insert all `eval_batch_items`; zero queued -> batch `done` now. Commit -> schedule `runBatch`. 40001 -> retry the whole admission (max 3).
Runner (T13): for each queued item in order: `await withDeadline(runs.execute(ws, runId), deadlineFor(executions))` in try/catch; on deadline/reject -> `finishIfActive(failed, ...)`; next. End -> batch `done` (only if still `active`). Reaper (T10): `failInterrupted` runs (unchanged) + `interruptActiveBatches`.

## Tasks

### T1 Contract additions (both copies)
- Action: Add the shapes in "Contract additions" with SA-1..SA-6 applied; new fields on existing response shapes `.optional()`; `EvalRunAllInput = z.object({ confirm: z.literal(true) })`; `EvalEstimateQuery.trials` int 1..5; `EvalRunCreateInput.estimate = z.object({ cost_usd: z.number().nonnegative().nullable(), duration_ms: z.number().int().nonnegative().nullable(), executions: z.number().int().min(1) }).optional()`. Copy byte-identical to the client. Extend the contract test.
- Package / Type: server + client / backend
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/eval-pipeline.ts`, `client/src/vendor/shared/contracts/eval-pipeline.ts`, `server/test/eval-contract.test.ts`
- Covers: P-49 (+ shapes of P-11, P-21, P-23, P-27, P-35, P-42, P-45, P-46)
- Depends-on: -
- Acceptance: tests `EvalRunAllInput rejects {} and {confirm:false}`, `EvalRunSummary parses an old payload without the new fields`, `EvalRunEstimate accepts provider/model null with no_host_agent`, `EvalBatch parses a fixture with skipped and error items`, `estimate.executions 0 rejected` - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/eval-contract.test.ts test/vendor-shared-sync.test.ts && cd ../client && pnpm typecheck`
- Gotchas: never change the meaning of an existing field (AC-64). Do not touch `knowledge.ts` / `eval-ci.ts`. First client VALUE import of a new schema can break only `next dev` (client INSIGHTS 2026-12-02, line 8) - checked in T23. Null-vs-blocking rule of SA-1 can be a Zod `superRefine`.

### T2 DB schema + generated migration 0016
- Action: In `schema/eval.ts` add `evalBatches`, `evalBatchItems` and the `eval_runs` / `eval_run_results` changes from "Architecture"; export the new tables in `schema.ts`. Run `cd server && pnpm db:generate` once; read the SQL: only `CREATE TABLE`, `ADD COLUMN`, `DROP CONSTRAINT` / `ADD CONSTRAINT`, `CREATE INDEX`. No hand-written SQL.
- Package / Type: server / backend
- Skills: drizzle-orm-patterns
- Owned paths: `server/src/db/schema/eval.ts`, `server/src/db/schema.ts`, `server/src/db/migrations/0016_*.sql` (new, generated), `server/src/db/migrations/meta/*` (generated additions only)
- Covers: P-18, P-23, P-27, P-28, P-29, P-32, P-43, P-44 (storage)
- Depends-on: -
- Acceptance: no existing `.sql` modified; SQL contains `NULLS NOT DISTINCT` and `WHERE "status" = 'active'`; typecheck green; applying proven in T14 IT - verify with `cd server && pnpm typecheck && git status --porcelain src/db/migrations`
- Gotchas: the implementer guard blocks writes to `migrations/` (server INSIGHTS 2026-12-09, line 26) - if `pnpm db:generate` is blocked or prompts (rename question), STOP and report; the main session runs it. Give the new results unique a NEW name so drizzle emits drop + add. `eval_runs.batch_id` FK and `eval_batch_items.run_id` FK form a cycle by table, not by row - use `references(() => ...)` lazily, both `ON DELETE SET NULL`.

### T3 i18n catalogue (eval.json) - keys frozen
- Action: add these keys (additive; keep every existing key):
  - `callout.{label, moved(metric, direction, points, base, head, baseLabel, headLabel), flat, datasetChanged(base, head), configChange(field, base, head), regressed, fixed, errored, more(count), openCompare, metric.{recall, precision, grounding_pass_rate}, direction.{up, down}}`
  - `runDialog.{title, trials, executionsSkill(cases, trials, arms, total), executionsAgent(cases, trials, total), cost, duration, durationValue(min, sec), basisOwner(count, model), basisModel(count, model), noHistory(model), start, cancel, loading, estimateFailed, retry, skillDisabled, blocking.{no_active_cases, missing_api_key, run_active, too_many_executions, no_host_agent}}`
  - `runAll.{title, open, kind.{agent, skill}, columns.{kind, name, host, executions, cost, action}, start, skip, noHistory, openActiveRun, totals.{owners(count), executions(count), cost(amount), costAtLeast(amount, count), duration(value)}, limit(max), overLimit(total, max), nothing, confirm, cancel, conflict, result.{queued, skipped, error}}`
  - `batch.{title, latestTitle, owner, outcome, status, metrics, cost, announce(owner, status), state.{active, done, interrupted}, interrupted, deadline}`
  - `runs.{estimatedCost(est, act), estimatedDuration(est, act), singleArm, singleArmNote, host, hostDeleted, skillDisabled, arm.{with, without}, effect.{helped, hurt, no_effect_pass, no_effect_fail, error}, caseEffects.{title, case, with, without, effect, trial, sideBySide}}`
  - `lift.{title, with, without, lift, recall, precision, grounding, counts.{helped, hurt, no_effect_pass, no_effect_fail, error}, extraCost, basis(paired, excluded), noChange, none}`
  - `compare.skill.{title, baseLift, headLift, delta, effectChanges, absent, single_arm, hostDiffers, olderSingleArm}`
  - `dashboard.{runAllEvals, skills.{title, skill, host, recallLift, helpedHurt(helped, hurt), ranAt, neverRun, noPairedRun}}`
- Package / Type: client / ui
- Skills: frontend-architecture
- Owned paths: `client/messages/en/eval.json`
- Covers: P-6, P-15, P-21, P-41, P-43, P-44, P-45 (texts); NF-7
- Depends-on: -
- Acceptance: valid JSON, every key present, none removed - verify with `cd client && node -e "JSON.parse(require('fs').readFileSync('messages/en/eval.json','utf8'))" && pnpm test`
- Gotchas: single owner of `eval.json`; UI tasks report a missing key back. Numbers via ICU args.

### T4 Pure callout
- Action: `callout.ts`: `FLAT_THRESHOLD = 0.005`; `pickCalloutRuns({ latestFull, previousComparable, previousFull, active })` keeps only `scope==='full'` AND status `done|partial` (P-10); base = `previousComparable` (the AC-22 pair) when present, even if `previousFull` has another dataset; `buildCallout({ head, base, previousFull, headConfig, baseConfig, headResults, baseResults })` -> `EvalCallout | null` per P-2..P-7: order recall > precision > grounding on ties, skip nulls, all null -> `transitions_only`, all `< 0.005` -> `flat`, no same-dataset base but `previousFull` -> `dataset_changed` (`base_run_id` = previousFull id for "Open compare", no delta, no transitions); config changes only `model`, `strategy`, `skills`; transitions via `caseOutcome` (`scoring.ts:167`), cases present in both runs, `without` results ignored; lists sorted by head frozen name, max 5 + `more`.
- Package / Type: server / core
- Skills: typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/callout.ts` (new), `server/test/eval-callout.test.ts` (new)
- Covers: P-2, P-3, P-4, P-5, P-6, P-7, P-8, P-10, P-48
- Depends-on: T1
- Acceptance: tests `recall -0.125 vs precision +0.05 -> recall down`, `tie order`, `null skipped`, `all null -> transitions_only`, `all < 0.005 -> flat`, `0.005 -> moved`, `model change clause`, `dataset_changed: no comparable -> no transitions, base_run_id = previousFull`, `newest earlier has other dataset but older comparable exists -> base = comparable (same as AC-22)`, `7 regressed -> 5 + more 2`, `renamed case shows head name`, `absent in base is not a transition`, `failed / subset / running ignored`, `deterministic`, `callout.ts imports no container/adapters/llm` - verify with `cd server && pnpm exec vitest run test/eval-callout.test.ts && pnpm typecheck`

### T5 Pure estimate, block reason, plan + admission math, constants
- Action: `estimate.ts`: `armsFor(kind)`; `executionsFor(cases, trials, arms)`; `historyExecutions(run)`; `perExecutionAverages(runs)` (SA-7 duration rule); `pickHistory(bulkRows, owner, model)` -> owner tier (<= 10) else model tier (<= 20) else none, from ONE bulk result; `buildEstimate(...)` (provider/model null only with `no_host_agent`, SA-1); `selectBlockReason(...)` in the SA-1 order; `buildRunAllPlan(rows, activeBatchId)` (totals, `cost_complete`, `owners_without_history`, duration sum or null); `exceedsBatchCap(preparedExecutions[])`; `orderBatchOwners`; `resolveSkillHost(latestRunHostId, linkedAgents)`; `batchItemFrom(prepared | skip | error)`; `runnerDeadlineMs(executions, timeoutMs)` (SA-4); `shouldStoreQuote(quote, executions)` (SA-2). `constants.ts` += `ESTIMATE_OWNER_RUNS = 10`, `ESTIMATE_WORKSPACE_RUNS = 20`, `BATCH_WAITING_MESSAGE`, `TOO_MANY_EXECUTIONS(max, arms)` (skill text: every case runs twice), `BATCH_DEADLINE_ERROR = 'batch deadline exceeded'`, `RUNNER_GRACE_MS`.
- Package / Type: server / core
- Skills: typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/estimate.ts` (new), `server/src/modules/eval/constants.ts`, `server/test/eval-estimate.test.ts` (new)
- Covers: P-11, P-12, P-13, P-14, P-20, P-21, P-23 (item building), P-24 (order, deadline), P-26 (rule), P-39 (count), P-48
- Depends-on: T1
- Acceptance: tests `8 x 2 x 2 = 32`, `averages exact`, `null cost excluded`, `null duration excluded from duration only`, `owner tier -> model tier -> none`, `block reason order`, `no host -> provider/model null`, `skill 60 x 1 = 120 -> too_many_executions`, `plan totals: cost_complete false with 1 owner without history`, `skip rows not in totals`, `exceedsBatchCap 500 false / 501 true`, `host resolution 3 cases`, `order agents then skills`, `deadline formula`, `quote stored only when executions equal` - verify with `cd server && pnpm exec vitest run test/eval-estimate.test.ts && pnpm typecheck`

### T6 Pure pairing (arms, effects, lift, skill compare)
- Action: `pairing.ts`: `armConfig(config, arm)`; `armOutcome(trials)` via `caseOutcome`; `caseEffect(with, without)` (P-34); `buildPairing(executions)` -> `{ pairing, case_effects, headline, cost_usd }` using `aggregateRun` (`scoring.ts:188`) over non-`error` cases per arm, lifts (null if either null), cases-passed lift, counts, arm costs, `extra_per_case_usd` (SA-7); `caseEffectsFromResults(results)`; `buildSkillCompare(base, head)` (lift deltas, effect changes incl. `absent` / `single_arm`, `host_differs` from frozen `config.agent_id`).
- Package / Type: server / core
- Skills: typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/pairing.ts` (new), `server/test/eval-pairing.test.ts` (new)
- Covers: P-31, P-33, P-34, P-35, P-36, P-37, P-38, P-45, P-48
- Depends-on: T1
- Acceptance: tests `captured prompts of both arms (runExecution + recording fake LLMProvider in the test) differ only by the skill block`, `arm outcome error > fail > pass`, `5 effects`, `one arm error -> effect error, excluded 1`, `recall lift +1.0`, `recall null in one arm -> lift null`, `headline = with arm over all with executions`, `cost null propagation; arm costs; extra per case`, `skill compare: deltas, helped -> hurt, single_arm, host_differs` - verify with `cd server && pnpm exec vitest run test/eval-pairing.test.ts && pnpm typecheck`
- Gotchas: do NOT edit `src/adapters/mocks.ts`; write the LLM double in the test.

### T7 Client hooks + selectors - names frozen
- Action: `lib/hooks/eval.ts` (keys under `["eval", WORKSPACE_KEY]`): `useEvalEstimate(kind, id, { trials, case_ids?, host_agent_id? }, enabled)` (params in the key, `staleTime: 0`, `retry: false`); `useRunAllPlan(enabled)`; `useConfirmRunAll()` (POST `{confirm:true}`; on success invalidate active runs, current batch, dashboard, and overview + history + cases of every queued owner; error exposes `code` + `details.batch_id`); `useCurrentEvalBatch()` (polls `GET /eval-batches/current` always while mounted: 2 000 ms when `active`, 5 000 ms otherwise; on each poll pure `terminalTransitions(prev, next)` -> invalidate that owner's overview, history, cases, case details, run detail and the dashboard); `useEvalBatch(id)`; `useStartEvalRun` variables += `estimate?`. Export from `index.ts`. New `lib/eval-selectors.ts`: `latestFinishedFullPaired(history)`, `latestFinishedPaired(history)`, `isSingleArmSkillRun(run)`.
- Package / Type: client / ui
- Skills: react-best-practices, frontend-architecture, react-testing-library
- Owned paths: `client/src/lib/hooks/eval.ts`, `client/src/lib/hooks/eval.test.tsx`, `client/src/lib/hooks/index.ts`, `client/src/lib/eval-selectors.ts` (new), `client/src/lib/eval-selectors.test.ts` (new)
- Covers: P-16, P-18 (body), P-22, P-27 (poll, discovery), P-28 (409 code), P-40/P-42 (selectors), cache/invalidation section
- Depends-on: T1
- Acceptance: tests `estimate query string`, `confirm invalidates dashboard, batch and queued owners' overview`, `409 exposes batch_id`, `empty -> active discovery without remount`, `run turning done invalidates its owner overview + history`, `start sends estimate with executions`, selectors `subset-only history -> no full paired`, `newer subset after full paired -> full selector keeps the full run, paired selector returns the subset`, `legacy single-arm skipped by paired selectors` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/lib/hooks/eval.test.tsx src/lib/eval-selectors.test.ts`

### T8 Repository extensions
- Action: `repository.ts`:
  - summary select (`:141`) += new run columns; `hostAgent` = `{ id: coalesce(host_agent_id, (config->>'agent_id')::uuid), name: coalesce(host_agent_name, live agents.name via alias) }` for skill runs, null for agent runs; `EvalRunInsert` += new columns; results carry `arm`.
  - `finish` (`:433`) becomes terminal-once (`WHERE status IN ('queued','running')`, returns whether it updated) + `pairing`; new `getRunStatus(ws, id)`.
  - `snapshotForRun` (`:361`): add `hostLinksSkill` WITHOUT the `skills.enabled` filter (today `:396` filters enabled, so a disabled skill fails `run-service.ts:212`, P-44) and the host name.
  - `lastResultPerCase` (`:311`): only `arm IS NULL OR arm = 'with'`.
  - new: `previousFull(ws, owner, before)`; `estimateHistoryBulk(ws, models[], owners[])` ONE query with `row_number()` per (owner, model) <= 10 and per model <= 20; `runAllCandidates(ws)` (enabled agents + provider + active-case count; skills + `enabled` + active-case count + linked agents `{id, name, provider}` by name + latest run host id `coalesce(host_agent_id, config->>'agent_id')` of any status/scope); batches: `insertBatch(tx)`, `activeBatch(ws, exec)`, `latestBatch(ws)`, `getBatch(ws, id)`, `insertBatchItems(tx, rows)`, `batchItems(ws, id)`, `batchRuns(ws, id)`, `setBatchStatus(ws, id, status, onlyIfActive)`, `interruptActiveBatches()`; `dashboardSkillRows(ws)` (skills with >= 1 active case + `last_run` latest finished any scope + `last_full` latest finished full with `arms = 2`).
- Package / Type: server / backend
- Skills: drizzle-orm-patterns, onion-architecture
- Owned paths: `server/src/modules/eval/repository.ts`
- Covers: P-13, P-20, P-23, P-27, P-28, P-29, P-42, P-44, P-46 (queries)
- Depends-on: T2
- Acceptance: typecheck; behaviour proven in T14 IT (`history bulk excludes null cost`, `lastResultPerCase ignores without arm`, `disabled linked skill passes link check`, `finish after failed is a no-op`, `renamed host keeps frozen name`) - verify with `cd server && pnpm typecheck`
- Gotchas: every query scoped by `workspaceId` (batch items through their workspace-scoped batch); list queries never select `frozen_cases`; `config->>'agent_id'` is a jsonb path, not the full `config`. No business rules.

### T9 Helpers: DTO mapping + compare skill section
- Action: `helpers.ts`: `toRunSummary` (`:213`) fills `arms`, `batch_id`, `estimate`, `host_agent`, `skill_disabled_at_start`, `pairing`; `toExecutionResults` (`:258`) `arm`; `toRunDetail` (`:264`) `case_effects`; `outcomesByCase` (`:348`) ignores `without`; `buildCompare` (`:403`) adds `skill` for skill owners, `null` for agents; new `toBatch(batchRow, items, runs)` -> `EvalBatch`.
- Package / Type: server / core
- Skills: typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/helpers.ts`, `server/test/eval-helpers.test.ts`
- Covers: P-18 (summary), P-27 (batch DTO), P-37 (compare keeps with arm), P-42, P-43, P-45
- Depends-on: T1, T2, T6
- Acceptance: tests `legacy row -> arms 1, pairing null, case_effects []`, `paired -> case_effects`, `paired compare ignores without in case_changes, fills skill`, `agent compare -> skill null`, `toBatch keeps skipped/error items and orders by position`, `deleted host -> name null`, existing tests green - verify with `cd server && pnpm exec vitest run test/eval-helpers.test.ts && pnpm typecheck`

### T10 Run service: prepareRun, paired skill runs, quote, reaper
- Action: `run-service.ts`:
  - extract `prepareRun(tx, ws, owner, input)` (snapshot + validation + frozen insert values incl. `arms`, `host_agent_id`, `host_agent_name`, `skill_disabled_at_start = !skill.enabled`; link check via `snap.hostLinksSkill`; executions via `executionsFor(..., armsFor(kind))` -> `AppError('too_many_executions', TOO_MANY_EXECUTIONS(...), 422)`); `startInTx` = `prepareRun` + `insertRun` (behaviour kept);
  - estimate: optional injected `estimator?: (ws, owner, scope) => Promise<{cost_usd, duration_ms}>` (default none -> nothing stored; wired in T14); `shouldStoreQuote` -> store the quote, else recompute via estimator (SA-2);
  - 409 (`:157-161`): winner with `batchId` -> `BATCH_WAITING_MESSAGE` (P-25);
  - `execute` (`:287-326`): skill runs with `arms === 2`: per case, per trial, `with` then `without` via `armConfig`; before each execution `getRunStatus` - not `running` -> stop without writing; results with `arm`; end via `finishIfActive` with status over all executions, headline metrics, both-arm cost, `pairing`; agent runs unchanged (`arm` null). Logs: ids, arm, counts only;
  - `reapInterrupted` (`:343`) also calls `interruptActiveBatches`.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security, unit-testing
- Owned paths: `server/src/modules/eval/run-service.ts`, `server/test/eval-run-service.test.ts`, `server/test/eval-snapshot.test.ts`
- Covers: P-18, P-19, P-25, P-29 (reaper), P-30, P-31, P-32, P-36, P-37, P-38, P-39, P-44, P-47
- Depends-on: T5, T6, T8, T9
- Acceptance: tests (in-memory repo, scripted LLM double that finds the bug only with the skill block) `skill run -> 2 results per case x trial, with then without`, `helped, recall lift +1.0 stored`, `headline = with arm`, `one arm throws -> partial, excluded 1`, `LLM calls == cases x trials x 2`, `30 x 2 skill -> 422 too_many_executions mentioning twice`, `disabled skill -> run created, flag true`, `quote stored when executions equal; recomputed when a case was added`, `no estimator -> estimate null`, `manual start while batch run queued -> 409 batch message`, `run failed externally mid-run -> execute stops, no later result, status stays failed`, `reaper interrupts active batches`, `agent run unchanged`, existing tests green - verify with `cd server && pnpm exec vitest run test/eval-run-service.test.ts test/eval-snapshot.test.ts && pnpm typecheck && cd ../reviewer-core && npm test`
- Gotchas: keep the per-execution await-settle (`executor.ts:103-108`, server INSIGHTS 2026-12-09 line 36); the runner-level deadline is T13's. Do not edit `executor.ts` / `mocks.ts`. `app.ts:92` constructs the service without an estimator - must keep working.

### T11 Estimate service + run-all plan
- Action: `estimate-service.ts` `EvalEstimateService(container, deps?)`: `estimate(ws, owner, query)` - owner in ws (404); skill host = `query.host_agent_id` (must be a linked agent of ws, else blocking `no_host_agent`) or `resolveSkillHost`; none -> 200 with `provider/model` null + `no_host_agent` (SA-1); subset ids validated as `run-service.ts:197-199`; key presence via `container.llm(provider)` catching `ConfigError` (no model call); active run; history via ONE `estimateHistoryBulk`; `skill_disabled` notice. `forScope(ws, owner, scope)` (for the injected estimator). `planRunAll(ws)`: `runAllCandidates` + `activeBatch` + one `estimateHistoryBulk` for all models/owners + key check once per provider -> `buildRunAllPlan`. Never writes.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/estimate-service.ts` (new), `server/test/eval-estimate-service.test.ts` (new)
- Covers: P-11, P-12, P-13, P-14, P-20, P-21, P-44 (notice), P-48, NF-2 (bounded queries)
- Depends-on: T5, T8
- Acceptance: tests with fakes `agent estimate basis owner_model`, `fallback model tier`, `missing key -> missing_api_key, LLM never called`, `active run -> run_active + id`, `skill without linked agent -> 200, provider/model null, no_host_agent`, `host unlinked -> no_host_agent`, `plan: disabled agent not listed, no-host skill skipped, running owner skipped with active_run_id`, `50 owners / 3 models / 2 providers -> estimateHistoryBulk called once, llm() twice`, `no write method called` - verify with `cd server && pnpm exec vitest run test/eval-estimate-service.test.ts && pnpm typecheck`

### T12 Query service: callout, dashboard skills, compare skill
- Action: `query-service.ts`: `overview` (`:135`) for agents: `previousFull` + `pickCalloutRuns`; load configs (`getRun`) + results (`listByRun`) of head and base -> `callout`; skills -> `callout: null`; `dashboard` (`:166`) += `skills` from `dashboardSkillRows` (SA-6); `compare` gives `buildCompare` the configs so it fills `skill`.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, unit-testing
- Owned paths: `server/src/modules/eval/query-service.ts`, `server/test/eval-query-service.test.ts`
- Covers: P-1 (server), P-2..P-10 (wiring), P-45, P-46
- Depends-on: T4, T8, T9
- Acceptance: tests `one full run -> callout null`, `two full runs -> moved, ids = overview pair`, `skill -> callout null`, `dashboard skill with subset-only history -> last_run set, last_full null (not "never run")`, `agent table unchanged`, existing tests green - verify with `cd server && pnpm exec vitest run test/eval-query-service.test.ts && pnpm typecheck`

### T13 Batch service: admission tx, contained runner, current/get
- Action: `batch-service.ts` `EvalBatchService(container, deps?)` (injectable `runs: Pick<EvalRunService,'prepareRun'|'execute'>`, `estimator`, `repo`, `runInTx`, `schedule`, `deadlineMs`, `keyCheck`): `confirm(ws)` = the admission flow in "Architecture" (DB unique for the active batch, savepoints per owner, cap on prepared inputs, typed skips: `MissingKeyError` / pre-tx key check -> `missing_api_key`, active run -> `run_active` + id, codes `no_active_cases` / `too_many_executions` / `no_host_agent`, other -> `error` via `safeErrorMessage`); `runBatch(ws, batchId)` = contained runner (deadline + try/catch + `finishIfActive` + batch `done`); `current(ws)` -> `[active ?? latest]`; `get(ws, id)` (404).
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security, unit-testing
- Owned paths: `server/src/modules/eval/batch-service.ts` (new), `server/test/eval-batch-service.test.ts` (new)
- Covers: P-22, P-23, P-24, P-26, P-27, P-28, P-29
- Depends-on: T10, T11
- Acceptance: tests with fakes `3 owners, one running -> 2 queued + 1 skipped (no 409)`, `insert unique violation on one owner -> only that owner skipped`, `prepared total 501 -> 422, no insert called`, `execute that never settles -> run failed batch deadline, next run executes`, `execute that rejects -> run failed, next run executes`, `runs executed one at a time (overlap 0) agents then skills`, `batch done at the end`, `active batch unique violation -> 409 batch_id`, `zero queued -> batch done, get resolves`, `current returns latest interrupted when none active` - verify with `cd server && pnpm exec vitest run test/eval-batch-service.test.ts && pnpm typecheck`
- Gotchas: use fake timers or a tiny injected `deadlineMs` for the never-settling test; vitest `testTimeout` is 120 s (`server/vitest.config.ts`), keep each test < 1 s. Savepoint = `tx.transaction(...)` inside the outer drizzle tx; a failed statement without a savepoint aborts the whole Postgres tx.

### T14 Routes + composition, IT tests, README
- Action: `routes.ts`: compose `estimates = new EvalEstimateService(container)`, `runs = new EvalRunService(container, { logger, estimator: estimates.forScope })`, `batches = new EvalBatchService(container, { runs, estimator: estimates.forScope, logger })`; new routes from "API surface" (estimate querystring Zod with `case_ids` comma split; run-all body `EvalRunAllInput`, NOT nullish; `/eval-batches/current` before `/:id`; 202 for confirm). No change to `modules/index.ts`, `app.ts` or `package.json`. Unit `eval-parity-routes.test.ts` (no DB). IT `eval-parity.it.test.ts`: migration 0016 applies; legacy rows read as single arm; paired skill run via routes with a scripted `LLMProvider` override -> both arms stored; P-47: seed reviews/findings/agent_runs/run_skills/agent_skills/skills rows, snapshot their full values (incl. skill statistics) -> after a paired run deep-equal; disabled skill run allowed; estimate writes nothing; cap race: 5 agents x 100 cases + 1 agent with 0 active cases, plan, add 1 case to the 6th, confirm -> 422 and 0 new `eval_batches` / `eval_runs` / items; two `EvalBatchService` instances confirm concurrently -> one 202 + one 409; manual start racing admission -> that owner `skipped run_active`, others queued; reload mid-batch -> `GET /eval-batches/current` shows queued/skipped/error items; confirm -> reaper -> `current` = `interrupted` with all items; renamed host keeps frozen name; bounded check: plan for 50 owners completes with the fixture (timing logged, not asserted). README: API map, L-P1.
- Package / Type: server / backend + docs
- Skills: fastify-best-practices, onion-architecture, unit-testing
- Owned paths: `server/src/modules/eval/routes.ts`, `server/README.md`, `server/test/eval-parity-routes.test.ts` (new), `server/test/eval-parity.it.test.ts` (new)
- Covers: P-11, P-14 (no write), P-22, P-26, P-28, P-29, P-47, P-48, P-50, NF-2 (bounded)
- Depends-on: T12, T13
- Acceptance: `POST /eval-run-all` with no body or `{confirm:false}` -> 422 and no service call; `trials=6` -> 422; `/eval-batches/current` not shadowed; verify:l06 selection: `pnpm exec vitest list test/eval- test/vendor-shared-sync.test.ts --exclude '**/*.it.test.ts' --exclude '**/*.bench.ts'` lists every new `eval-*.test.ts` + `vendor-shared-sync.test.ts` and NOT `eval-parity.it.test.ts`; `pnpm verify:l06` exits 0 with Docker stopped and no keys, < 60 s - verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm verify:l06`; main session runs `pnpm exec vitest run test/eval-parity.it.test.ts test/eval-pipeline.it.test.ts test/eval-concurrency.it.test.ts` with Docker (Colima, server INSIGHTS 2026-11-24) and saves the output for plan-verifier.
- Gotchas: Fastify gives `null` for a bodyless POST (server INSIGHTS 2026-12-09, line 27) - here that must FAIL (422). `ValidationError` is 422 (line 22). If `vitest list` is missing in vitest 2.1, use `pnpm verify:l06 --reporter=verbose` and check the file list.

### T15 Run dialog (shared)
- Action: `components/eval-run-dialog/` `EvalRunDialog({ owner, hostAgentId?, caseIds?, onStarted, onClose })`: trials 1..5 -> `useEvalEstimate`; executions line, cost via `formatCost`, duration, basis / no-history line, blocking text, `estimateFailed` + Retry on request error, skill-disabled notice; Start enabled ONLY when the loaded estimate matches the current trials/case ids/host, `blocking` is null and no error (SA-1); Start sends `{ trials, case_ids, host_agent_id, estimate: { cost_usd, duration_ms, executions } }`. Pure `helpers.ts` (`formatDuration`, `canStart`). Portal, own Esc + focus return (+ optional Tab containment).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-run-dialog/**` (new)
- Covers: P-15, P-16 (dialog), P-44 (notice), NF-6
- Depends-on: T3, T7
- Acceptance: tests `trials change updates executions and cost`, `no history text`, `run_active -> Start disabled + reason`, `no host -> Start disabled, no provider/model shown`, `host unlinked while open -> refetch shows no_host_agent, Start disabled`, `estimate request error -> Start disabled + retry`, `Start disabled while the estimate for new trials is loading`, `skill 8 x 1 x 2 = 16`, `$0.0036`, `Esc closes, focus returns` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/eval-run-dialog`
- Gotchas: kit `Modal` ignores Esc (client INSIGHTS line 22); portal modals opened inside cards (line 17).

### T16 Callout banner (shared)
- Action: `components/eval-callout/` `EvalCallout({ callout, onOpenCompare })`: `moved | flat | dataset_changed | transitions_only` from i18n templates + values only; points one decimal; direction as text + sign; config clauses; regressed / fixed / errored with "+N more"; "Open compare" whenever `base_run_id` is set (also `dataset_changed`); `role="status" aria-live="polite"`; null -> nothing.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-callout/**` (new)
- Covers: P-1 (rendering), P-6, P-7 (display), P-9, NF-6
- Depends-on: T1, T3
- Acceptance: tests `"down 12.5 pt", v3 -> v4`, `flat`, `dataset changed + Open compare`, `+2 more`, `<b> literal`, `Open compare passes base/head`, `polite live region` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/eval-callout`

### T17 Run detail + run history: arms, effects, estimate, host
- Action: `eval-run-detail/`: "estimated $X / actual $Y", "estimated 4 min / actual 5 min" (`-` for null), host line (frozen name, `hostDeleted` when null), skill-disabled notice, single-arm label (`isSingleArmSkillRun` logic inline or via props), per-case effects table, row open -> both arms side by side per trial. `eval-run-history/`: "single arm" label for legacy skill runs.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-run-detail/**`, `client/src/components/eval-run-history/**`
- Covers: P-18 (display), P-42 (detail), P-43, P-44 (detail), NF-6
- Depends-on: T1, T3
- Acceptance: tests `estimated vs actual with -`, `effects table`, `side by side arms`, `legacy single arm`, `deleted host text`, `agent run unchanged`, existing tests green - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/eval-run-detail src/components/eval-run-history`

### T18 Compare: skill lift section
- Action: `eval-compare/`: when `compare.skill` is set: base -> head lift + signed delta per metric, effect changes, host warning next to the AC-46 warning, "-" + "older run has no without-skill arm" for single-arm sides.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-compare/**`
- Covers: P-45 (display), NF-6
- Depends-on: T1, T3
- Acceptance: tests `lift deltas signed`, `helped -> hurt`, `host warning`, `single-arm side -`, `agent compare no skill section` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/eval-compare`

### T19 Eval cases panel: callout, Run dialog, case effect
- Action: `eval-cases-panel/`: `EvalCallout` between `RegressionAlert` and `EvalMetricCards` (`EvalCasesPanel.tsx:81-82`) for agents; "Open compare" opens the existing compare modal with `base_run_id`/`head_run_id`; "Run all" (`:99`) opens `EvalRunDialog` (with `hostAgentId`); row Run and Case Editor Run / Run-on-save still start at once (P-17); skill rows show the effect from `useEvalRun(latestFinishedPaired(ov.history)?.id)` `case_effects`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/eval-cases-panel/**`
- Covers: P-1 (agent Evals tab), P-9, P-16, P-17, P-42 (row)
- Depends-on: T7, T15, T16, T17
- Acceptance: tests `banner below alert, above cards`, `Run all opens dialog, no start before Start`, `row Run starts at once`, `skill row effect from a newer subset paired run`, existing tests green - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/eval-cases-panel`

### T20 Skill Evals tab: lift panel
- Action: SkillEditor `EvalsTab/_components/SkillLiftPanel/` (new), source = `latestFinishedFullPaired(overview.history)`: tiles per metric (with, without, signed lift, text labels), effect counts, extra cost per case, "lift over N paired cases, M excluded (error)"; all lifts 0/null and no helped/hurt -> `lift.noChange`; no paired full run but a single-arm one -> `runs.singleArm`; none -> `lift.none`. Mount above the panel in `EvalsTab.tsx`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/skills/[id]/_components/SkillEditor/_components/EvalsTab/**`
- Covers: P-40, P-41, P-43 (tab)
- Depends-on: T19
- Acceptance: tests `tiles +12.5 pts`, `counts`, `zero lift text`, `excluded line`, `newer subset run does not replace the full paired tiles`, `single arm text`, existing tests green - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/skills/[id]/_components/SkillEditor/_components/EvalsTab"`

### T21 Eval Dashboard: Run all dialog, batch panel, skills section
- Action: `src/app/evals/_components/`: replace the client loop (`EvalDashboardView.tsx:30`) with `RunAllModal/` (`useRunAllPlan`: rows, skip reasons; `run_active` row opens the shared `eval-run-detail` drawer for `active_run_id`; totals "$X" / "at least $X (N without history)", duration; 500 limit; Confirm disabled over limit or with 0 owners; Confirm -> `useConfirmRunAll`; result rows; 409 text); `BatchPanel/` (`useCurrentEvalBatch`, mounted always: active batch or latest finished/interrupted with `latestTitle`; one row per item incl. skipped/error; run status text, metrics, cost; polite announcement only when a status changes, not per poll); `SkillsSection/` (SA-6: name, host, recall lift + helped/hurt from `last_full`, ran at from `last_run`, "never run" only when `last_run` null, `noPairedRun` otherwise). Portal + Esc + focus return.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/evals/_components/**`
- Covers: P-20, P-21 (display), P-26 (dialog), P-27, P-28 (display), P-29 (display), P-46, NF-6
- Depends-on: T3, T7
- Acceptance: tests `plan rows + skip reasons`, `run_active opens the run detail of active_run_id`, `at least $X`, `over 500 -> Confirm disabled`, `0 eligible -> Nothing to run`, `confirm -> queued/skipped rows + panel`, `panel shows latest interrupted batch on mount`, `batch appears without reload when the poll returns one`, `announcement only on status change`, `skills: subset-only -> ran at, no lift, not never run`, `409 text` - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/app/evals/_components`

### T22 Agent dashboard page: callout + Run dialog
- Action: `AgentEvalDashboardView`: `EvalCallout` between `RegressionAlert` and `EvalMetricCards` (`AgentEvalDashboardView.tsx:98-99`); "Open compare" opens the compare modal; "Run eval" (`:35`) opens `EvalRunDialog`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-testing-library
- Owned paths: `client/src/app/evals/agents/_components/AgentEvalDashboardView/**`
- Covers: P-1 (dashboard page), P-9, P-16
- Depends-on: T15, T16
- Acceptance: tests `callout between alert and cards`, `Run eval opens dialog`, existing tests green - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/app/evals/agents`

### T23 Final gate + live smoke (main session)
- Action: all package checks; IT run (T14) with Docker; `next dev` smoke of `/evals`, an agent page, agent and skill Evals tabs (first value imports, INSIGHTS line 8); one real paired skill run + one Run all with a non-reasoning model (server INSIGHTS lines 9, 36); restart the API mid-batch once and reload `/evals` (interrupted report); record outputs, screenshots and the informal timings (overview, estimate, plan).
- Package / Type: e2e / docs
- Skills: -
- Owned paths: `specs/2026-12-10-eval-parity/verification.md` (new)
- Covers: P-29 (live), P-47, P-50 (evidence)
- Depends-on: T14, T19, T20, T21, T22
- Acceptance: verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm verify:l06 && cd ../client && pnpm typecheck && pnpm test && cd ../reviewer-core && npm run typecheck && npm test && cd ../e2e && npm run typecheck`

## Parallel groups
`[T1, T2, T3] -> [T4, T5, T6, T7, T16, T17] -> [T8, T9, T15, T18, T21] -> [T10, T11, T12, T19, T22] -> [T13, T20] -> [T14] -> [T23]`
23 tasks, max 6 at once (G2). T10 no longer needs T11 (estimator injected in T14). Single-agent mode: the same order.

## Testing strategy
- server unit, all selected by `pnpm verify:l06` (`server/package.json:13`; no Docker, no keys): new `eval-callout`, `eval-estimate`, `eval-pairing`, `eval-estimate-service`, `eval-batch-service`, `eval-parity-routes`; changed `eval-contract`, `eval-helpers`, `eval-run-service`, `eval-snapshot`, `eval-query-service`; `vendor-shared-sync`. Selection proven with `vitest list` (T14). No-LLM proof: pure modules import no container/adapters/llm; estimate/plan services call the LLM 0 times; paired runs exactly executions x 2.
- server integration (main session, Docker): `eval-parity.it.test.ts` (admission races, cap race, reload/restart report, P-47 values, frozen host) + base `eval-pipeline`, `eval-concurrency` as regression.
- client: colocated tests per task (`pnpm exec vitest run <path>`, client INSIGHTS line 20); full `pnpm typecheck && pnpm test` in T23.
- reviewer-core: no change; `npm test` in T10 and T23 as a guard.

## Risks & mitigations
- R1 drizzle-kit prompts on the unique swap or the FK cycle -> new constraint name, lazy references; stop and report if prompted (T2).
- R2 L-P1: a run stopped by the runner deadline may still have a provider call in flight while the next run starts (adapters cannot cancel; base R3). Terminal-once `finish` + status check per execution keep the data correct; README documents the overlap.
- R3 Admission locks up to N owner rows in one tx: case edits for those owners wait until commit (short, reads + inserts only). 40001 retries max 3.
- R4 Paired runs double cost and time; the dialog shows it first (OD-9/OD-14).
- R5 EC-29 prompt caching biases `without` cost/time (OD-17). Accepted.
- R6 Optional new fields: every new UI read uses `?? null` / defaults; legacy-payload tests (T1, T9, T17).
- R7 Mixing arms in `lastResultPerCase` / `outcomesByCase` -> explicit tests (T9, T14).
- R8 Reaper stays global (single-instance local-first, main-session decision); a second API instance would interrupt the first one's live batch. Documented, unchanged from base R4.
- Out of scope noticed: `dashboard.runAllAgents` key unused after T21 (kept).

## Traceability
| P | Tasks | Tests |
|---|---|---|
| P-1 | T12, T16, T19, T22 | `one full run -> callout null`; banner position |
| P-2..P-8 | T4, T12 | `eval-callout` |
| P-9 | T16, T19, T22 | `Open compare passes base/head` |
| P-10 | T4, T12 | `failed / subset / running ignored` |
| P-11..P-14 | T5, T11, T14 | `eval-estimate`, `eval-estimate-service`, IT `estimate writes nothing` |
| P-15 | T15 | Start gating tests (no host, unlinked, error, loading) |
| P-16, P-17 | T7, T15, T19, T22 | `Run all opens dialog`, `row Run starts at once` |
| P-18, P-19 | T2, T5, T9, T10, T17 | `quote stored / recomputed`; `estimated vs actual` |
| P-20, P-21 | T5, T8, T11, T21 | plan math, plan service, RunAllModal |
| P-22 | T1, T13, T14 | `EvalRunAllInput rejects`, route 422 |
| P-23 | T5, T10, T13, T14 | `2 queued + 1 skipped`, savepoint skip, IT race |
| P-24 | T5, T13 | `never settles`, `rejects`, `overlap 0 in order` |
| P-25 | T10 | `409 batch message` |
| P-26 | T13, T14, T21 | `501 -> 422, no insert`; IT cap race; Confirm disabled |
| P-27 | T7, T8, T9, T13, T21 | `current`, empty -> active discovery, reload IT |
| P-28 | T2, T13, T14, T21 | DB unique; IT two instances |
| P-29 | T8, T10, T13, T14, T21, T23 | reaper -> `interrupted` report |
| P-30..P-32 | T2, T6, T10 | `with then without`, `prompts differ only by skill block` |
| P-33..P-38 | T6, T10 | `eval-pairing`, run-service |
| P-39 | T5, T10 | `too_many_executions mentioning twice` |
| P-40, P-41 | T7, T20 | selectors, SkillLiftPanel |
| P-42 | T7, T9, T17, T19 | `case_effects`, effects table, row effect |
| P-43 | T9, T17, T20 | `single arm` |
| P-44 | T8, T10, T11, T15, T17 | `disabled skill -> run created`, notices |
| P-45 | T6, T9, T18 | skill compare |
| P-46 | T8, T12, T21 | `subset-only not never run` |
| P-47 | T10, T14 | IT values unchanged |
| P-48 | T4, T5, T6, T11, T14 | import guards, LLM call count |
| P-49 | T1 | `vendor-shared-sync` |
| P-50 | T14, T23 | `vitest list` + `pnpm verify:l06` |

## Red-flags check
- DAG ok: every `Depends-on` points to an earlier group (T9 -> T6; T10 -> T5/T6/T8/T9; T13 -> T10/T11; T14 -> T12/T13; T19 -> T15/T16/T17; T20 -> T19).
- Owned paths disjoint per group: G1 contracts / schema + migrations / `eval.json`; G2 `callout.ts`, `estimate.ts`+`constants.ts`, `pairing.ts`, hooks + `eval-selectors.ts`, `eval-callout/`, `eval-run-detail/`+`eval-run-history/`; G3 `repository.ts`, `helpers.ts`, `eval-run-dialog/`, `eval-compare/`, `app/evals/_components/`; G4 `run-service.ts`, `estimate-service.ts`, `query-service.ts`, `eval-cases-panel/`, `AgentEvalDashboardView/`; G5 `batch-service.ts`, SkillEditor `EvalsTab/`; G6 `routes.ts`. Owned by no task: `executor.ts`, `scoring.ts`, `mocks.ts`, `app.ts`, `modules/index.ts`, `package.json`.
- Every P covered: 50/50.
- Do-not-touch: no existing migration edited (0016 generated); no lock file; no `.env`, `server/clones/`; contract edited identically in both copies in ONE task (T1) with the sync test; `knowledge.ts` / `eval-ci.ts` untouched.

## Spec gaps (status after rev 2)
- G1 block-reason order -> SA-1. G2 no-host estimate -> SA-1 (typed blocked estimate, main-session decision). G3, G4, G5, G8 -> SA-7. G6 `.optional()` new fields -> accepted by the main session (no spec edit needed beyond SA notes). G7 P-42 row effect -> client selector, no contract field.
