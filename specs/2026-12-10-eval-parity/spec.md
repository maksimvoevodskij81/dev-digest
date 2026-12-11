# Eval Parity: Callout, Pre-run Estimate, Run All, Skill With/Without - Spec
Status: approved (2026-12-10, user accepted all OD-1..OD-19 defaults)          Date: 2026-12-10          Source: caller brief 2026-12-10 (four capabilities A-D, "parity with or better than the reference"); base spec `specs/2026-12-09-eval-pipeline/spec.md` (AC-1..AC-73, L1..L11) + `plan.md`; our code `server/src/modules/eval/*`, `server/src/db/schema/eval.ts`, `contracts/eval-pipeline.ts`, `client/src/components/eval-*`, `client/src/app/evals/**`, SkillEditor/AgentEditor `EvalsTab`; design input only (not copied): `upstream/full-functionality` `server/src/modules/eval/{callout,scoring,service,routes}.ts`, `client/.../RunAllModal.tsx`, `specs/15-skill-eval-cases.md`

## Open decisions (defaults taken - confirm in one pass)
Each default is also marked inline as `[DEFAULT - confirmed]`.

| # | Decision | Default taken | Alternative |
|---|---|---|---|
| OD-1 | Callout when the previous full run has another dataset version | Say "dataset changed v<a> -> v<b>", show no metric delta and no transitions (P-6) | Compare only on cases present and unchanged in both runs |
| OD-2 | Callout vs the existing regression alert (AC-52) | Both stay; the alert keeps its 0.02 threshold, the callout is the neutral summary below it (P-1) | Merge: the callout replaces the alert (alert text becomes a callout variant) |
| OD-3 | Where the callout shows | Agent dashboard page + agent Evals tab only (P-1) | Also the skill Evals tab, based on lift |
| OD-4 | "Nothing moved" threshold | abs(delta) < 0.005 (0.5 pt) on every metric (P-4) | 0 (any change is named) or 0.01 |
| OD-5 | Estimate history | Last 10 finished priced runs of the same owner + same model; else last 20 of the same model in the workspace; else "no history" (P-12, P-13) | Same owner only (no workspace fallback) |
| OD-6 | Keep the estimate on the run | Yes: run stores estimated cost/duration; run detail shows "estimated vs actual" (P-18) | Do not store it |
| OD-7 | Which starts show the Run dialog | "Run all evals" and dashboard "Run eval" only; single-case Run and Run-on-save start at once (P-16, P-17) | Every start shows the dialog |
| OD-8 | Run all scope | Agents AND skills with active cases; skill host = host of its latest run if still linked, else first linked agent by name (P-20) | Agents only (skills stay manual) |
| OD-9 | Run all execution | Batch runs execute one at a time (concurrency 1) in a fixed order (P-24) | Bounded concurrency 2 |
| OD-10 | Batch size cap | 500 executions per batch (P-26) | No cap beyond the per-run 100 (NF-3) |
| OD-11 | Batch progress after reload | Runs carry a batch id; the dashboard rebuilds the batch panel from it (P-27) | Client memory only (lost on reload) |
| OD-12 | Parallel batches | One active batch per workspace; second Run all -> 409 (P-28) | Allow several |
| OD-13 | Arm composition | With = host frozen config + ONLY the skill under test (keeps base AC-60 / D9); without = same with NO skill section (P-31) | Reference style: host's real linked skills with vs without this skill |
| OD-14 | Single-arm skill runs | Every new skill run is paired; no toggle (P-30) | Toggle "Measure lift (2x cost)" |
| OD-15 | Errors in paired runs | Case with any errored execution in either arm -> effect `error`, excluded from BOTH arms' paired metrics and lift; headline run metrics stay the with-arm by base AC-39 (P-36, P-37) | Headline = paired with-arm metrics too |
| OD-16 | Skill disabled in the workspace (`skills.enabled = false`) | Run allowed; Run dialog and run detail say "disabled in real reviews - its body is still sent to the model"; flag stored on the run (P-44) | Refuse the run (422) |
| OD-17 | Arm order inside one case x trial | With first, then without (P-32) | Alternate the order per trial to cancel order effects |
| OD-18 | Skills on the Eval Dashboard | Compact Skills section (P-46) | No skills section; Run all rows only |
| OD-19 | Verify entry point | Extend `pnpm verify:l06` with the new pure tests (P-50) | New `verify:l06-parity` script |

## Problem & goals
The base Eval Pipeline (AC-1..AC-73) measures one owner per click and shows numbers, but the user
still has to read tables to learn what changed, does not know what a run will cost before
clicking, starts runs owner by owner, and cannot tell if a skill helps at all: a skill run today
measures "host agent + skill", which mixes the skill's effect with the host's prompt and model.

- G1 Explain the latest change in one sentence, derived from stored data only, never model-written (A).
- G2 Show counts, cost and duration before money is spent, with an honest "no history" state (B).
- G3 Start every eligible owner in one confirmed action, bounded and with a per-owner report (C).
- G4 Measure a skill causally: same case, same host, with vs without the skill; lift and per-case effect (D).
- G5 Prove A, B (math), C (planning) and D (pairing, lift, effects) with pure tests, no model (verify).

## Non-goals
- Model-written summaries, explanations or recommendations of any kind (G1 is derived text only).
- Statistical significance, confidence intervals, or "is this noise" judgements (base L10 stays).
- Cross-owner ranking; skills are never compared against agents or each other.
- Cancelling a queued or running run or batch (not in base; out here too).
- Scheduling Run all (cron); it is always a user click.
- Token-count cost of a skill body (the reference's "lift vs tokens"); we show measured extra cost instead (P-38).
- Callout on the skill Evals tab (OD-3), new trend series for lift.
- Changing base scoring (AC-34..AC-39) or the meaning of any existing contract field.

## User stories
- US-1 As an agent author I see one sentence on the dashboard that says which metric moved most, by how much, under which prompt version, and which cases flipped, so that I know what changed without reading tables.
- US-2 As an agent or skill author I see how many executions a run will make and what it will probably cost and take before I start it, so that I do not spend money by surprise.
- US-3 As a workspace user I start eval runs for every agent and skill with cases in one confirmed action and see one result row per owner, so that I refresh all quality numbers at once without overloading the provider.
- US-4 As a skill author I run my skill's cases with and without the skill on the same host and see the lift per metric and which cases the skill helped or hurt, so that I know if the skill earns its place.
- US-5 As a skill author I compare two runs of my skill and see how the lift and per-case effects changed between skill versions, so that I can judge an edit.
- US-6 As the student/grader I run `pnpm verify:l06` without a model key and the new logic is proven, so that the extras are mechanically checked.

## Acceptance criteria (EARS)
`[V]` = must be covered by a pure-code test inside `pnpm verify:l06` (no model, no network, no Docker).

### A. Callout banner (extends AC-22, AC-45, AC-46, AC-52)
- P-1 Where an agent has a latest completed full run (`done` or `partial`) and an earlier completed full run, the agent dashboard page and the agent Evals tab shall show a callout banner above the metric cards and below the regression alert (AC-52) `[DEFAULT - confirmed]` (OD-2, OD-3). (US-1)
- P-2 The callout shall compare the latest completed full run (head) with the newest earlier completed full run with the same dataset version (base, the same pair as AC-22 deltas), and shall name: the metric among recall, precision and grounding pass rate with the largest absolute delta (ties: recall, then precision, then grounding), its direction (up / down) by text and sign, its magnitude in percentage points with one decimal, base and head values, and both prompt version labels (`v3 -> v4`, `skill v2` style labels as in AC-42). `[V]` (US-1)
- P-3 If a metric is null in base or head, then the callout shall skip that metric; if all three are null, the callout shall show only the case transitions. `[V]` (US-1)
- P-4 If every non-null metric moved by less than 0.005, then the callout shall say "No metric moved more than 0.5 pt" instead of naming a metric `[DEFAULT - confirmed]` (OD-4). `[V]` (US-1)
- P-5 When base and head differ in model, strategy or skill versions (frozen config, AC-25), the callout shall name each such change in one short clause ("model gpt-4.1-mini -> gpt-4.1"). `[V]` (US-1)
- P-6 If the newest earlier full run has a different dataset version than head and no earlier full run shares head's dataset version, then the callout shall say "Dataset changed (v<a> -> v<b>) since the last run - no like-for-like comparison" and shall show no metric delta and no case transition `[DEFAULT - confirmed]` (OD-1). `[V]` (US-1)
- P-7 The callout shall list case transitions between base and head using the case-level outcome of the compare view (AC-45: pass / fail / error per case, all trials): "regressed" = pass -> fail, "fixed" = fail -> pass, and separately "errored in latest run" = any -> error; each list is sorted by frozen case name, shows at most 5 names, then "+N more". `[V]` (US-1)
- P-8 The callout shall be a pure function of the two stored run summaries, their frozen configs and per-case outcomes; it shall make no model call and the same input shall always give the same output. `[V]` (US-1, G1)
- P-9 The callout shall offer "Open compare", which opens the existing compare view (AC-45) for base and head. (US-1)
- P-10 While a newer run of the agent is queued or running, the callout shall keep describing the two latest completed runs and shall not use `failed` runs or subset runs. `[V]` (US-1)

### B. Pre-run estimate (extends AC-24, AC-29, AC-32, AC-33, AC-60)
- P-11 When the client asks for an estimate for an owner (agent, or skill + host agent) with `trials` (1..5, default 1) and optional case ids, the server shall answer: cases in scope, trials, arms (1 for agents, 2 for skills, P-30), executions = cases x trials x arms, model and provider (the agent's, or the host's for skills), estimated cost in USD, estimated duration, the history basis, and a blocking reason if a start would fail. `[V]` (executions math) (US-2)
- P-12 The estimate shall compute per-execution averages from the newest up to 10 finished runs (`done` or `partial`) of the same owner with the same model and a non-null cost: average cost = sum of run costs / sum of their executions; average duration = sum of run durations / sum of their executions; an old run's executions = its cases x trials x its arms; estimated cost = executions x average cost; estimated duration = executions x average duration `[DEFAULT - confirmed]` (OD-5). `[V]` (US-2)
- P-13 If the owner has no such run, then the estimate shall use the newest up to 20 finished priced runs of any owner of the workspace with the same model, and shall label the basis "based on N runs of other agents/skills with <model>"; if there is none either, cost and duration shall be null and the basis "none". `[V]` (US-2)
- P-14 The estimate shall return as blocking reason one of `no_active_cases`, `missing_api_key`, `run_active` (with that run id), `too_many_executions` (NF-3, counting arms), `no_host_agent`, or null; it shall make no model call and no write. `[V]` (reason selection) (US-2)
- P-15 The Run dialog shall show: a trials picker (1..5), executions ("8 cases x 1 trial x 2 arms = 16 executions"), estimated cost (same money formatting as run cost, values below one cent with 4 decimals), estimated duration in minutes and seconds, the basis line ("based on 6 runs of this agent with <model>"), and for no history "No history for <model> yet - cost and time unknown"; Start shall be disabled while a blocking reason exists, and the reason shall be shown. (US-2)
- P-16 When the user activates "Run all evals" (agent or skill Evals tab) or "Run eval" on the agent dashboard page, the client shall open the Run dialog and shall start the run only on Start, with the trials chosen in the dialog. (US-2)
- P-17 When the user runs a single case (row Run) or Run-on-save fires (AC-20), the client shall start at once without the dialog `[DEFAULT - confirmed]` (OD-7). (US-2)
- P-18 When a run is started from the Run dialog or Run all, the server shall store on the run the estimated cost and duration shown at that moment; the run detail shall show "estimated $X / actual $Y" and "estimated 4 min / actual 5 min", with "-" when either side is null `[DEFAULT - confirmed]` (OD-6). (US-2)
- P-19 If the estimate and the start disagree (for example a case was added between them), then the start shall still use its own frozen snapshot (AC-25) and the stored estimate shall be recomputed for the started scope. (US-2)

### C. Run all (replaces the client loop of AC-57; AC-57 behaviour is kept)
- P-20 When the user activates "Run all" on the Eval Dashboard, the client shall open a confirm dialog from a server plan that lists every eligible owner: enabled agents with at least one active case, and skills with at least one active case and a host agent (host = the host of the skill's latest run if still linked, else the first linked agent by name) `[DEFAULT - confirmed]` (OD-8). (US-3)
- P-21 The plan and the dialog shall show per owner: kind, name, host (skills), executions, estimated cost (P-12, P-13) or "no history", and owners that will be skipped with their reason (`run_active` with a link to the active run, `missing_api_key`, `no_host_agent`, `too_many_executions`); totals: owners to start, executions, estimated cost as "$X" when every owner has history or "at least $X (N owners without history)", and estimated total duration (sum, as runs are sequential, P-24). `[V]` (eligibility, totals) (US-3)
- P-22 The server shall start a batch only when the request carries an explicit confirmation flag; without it, the server shall answer 422 and start nothing. `[V]` (US-3)
- P-23 When a batch is confirmed, the server shall re-check eligibility, create one `queued` run per eligible owner (each frozen at that moment, AC-25) under one batch id, and answer with one row per owner: `queued` + run id, or `skipped` + reason, or `error` + message; an owner with an active run shall be skipped (never a 409 for the whole batch). `[V]` (row building) (US-3)
- P-24 The server shall execute the runs of a batch one at a time (agents by name, then skills by name), starting the next when the previous ends in any status; a run that fails or times out shall not stop the batch `[DEFAULT - confirmed]` (OD-9). (US-3)
- P-25 While a batch run is `queued`, a manual start for the same owner shall be rejected with 409 as in AC-33, and the message shall say the run is waiting in a Run all batch. (US-3)
- P-26 If the planned batch has more than 500 executions in total, then the server shall reject the confirm with 422 and create no run; the dialog shall show the limit before confirm `[DEFAULT - confirmed]` (OD-10). `[V]` (US-3)
- P-27 While a batch has queued or running runs, the Eval Dashboard shall show a batch panel with one row per owner (status, metrics when finished, cost), refreshed at least every 3 s (AC-30), and the panel shall be rebuilt after a page reload `[DEFAULT - confirmed]` (OD-11). (US-3)
- P-28 If a batch is still active in the workspace, then a new Run all confirm shall be rejected with 409 and the active batch id `[DEFAULT - confirmed]` (OD-12). (US-3)
- P-29 When the server restarts, queued and running batch runs shall become `failed` "interrupted (server restart)" (AC-33a) and the batch panel shall show them as failed; no queued batch run shall start after a restart. (US-3)

### D. Skill evals with vs without (extends AC-59..AC-62; base AC-60 host choice kept)
- P-30 When a skill eval run starts (manual or Run all), the server shall make it a paired run: every case x trial is executed twice on the host agent, arm `with` and arm `without` `[DEFAULT - confirmed]` (OD-14). (US-4)
- P-31 The two arms shall use the same frozen host config (provider, model, system prompt, strategy), the same frozen case diff and PR meta, and differ only in the skill section: `with` = only the skill under test at its frozen version (AC-60); `without` = no skill section `[DEFAULT - confirmed]` (OD-13). `[V]` (assembled inputs differ only by the skill block) (US-4)
- P-32 For each case and trial the server shall run arm `with` and then arm `without` (sequential, 120 s timeout each, NF-5) `[DEFAULT - confirmed]` (OD-17), and shall store each execution as its own result with its arm; agent-run results have no arm. (US-4)
- P-33 For each case and arm, the arm outcome shall be `error` if any execution of that arm errored, else `pass` if all its trials pass (AC-38), else `fail`. `[V]` (US-4)
- P-34 The per-case effect shall be: `error` if either arm outcome is `error`; else `helped` (without fail, with pass); `hurt` (without pass, with fail); `no_effect_pass` (both pass); `no_effect_fail` (both fail). `[V]` (US-4)
- P-35 The server shall compute paired metrics for each arm with the base micro-average rules (AC-39) over the executions of the cases whose effect is not `error`, and lift per metric = with - without for recall, precision and grounding pass rate (null when either side is null), plus cases-passed lift = with passed - without passed. `[V]` (US-4)
- P-36 If a case's effect is `error`, then it shall be excluded from both arms' paired metrics and from every lift, and the run shall report the number of excluded cases `[DEFAULT - confirmed]` (OD-15). `[V]` (US-4)
- P-37 The headline metrics of a paired skill run (history, trend, AC-52 alerts, the agent-style compare) shall be the with-arm metrics computed by AC-39 over all with-arm executions (errors count as missed, base D8), so that existing surfaces keep their meaning `[DEFAULT - confirmed]` (OD-15). `[V]` (US-4)
- P-38 The run cost shall be the sum over both arms (null if any execution cost is null, AC-40); the run shall also report each arm's cost and the extra cost of the skill per case = (with cost - without cost) / cases (null if either is null). `[V]` (US-4)
- P-39 The run status shall follow AC-30 over all executions of both arms; the limit NF-3 shall count both arms (cases x trials x 2 <= 100) and its 422 message shall say that skill runs execute every case twice. `[V]` (US-4)
- P-40 The skill Evals tab shall show, for the latest finished full paired run: per metric a tile with with-arm value, without-arm value and signed lift in percentage points (sign and text, not colour only); counts of helped, hurt, no effect (pass), no effect (fail) and error; extra cost per case; and the line "lift over N paired cases, M excluded (error)". (US-4)
- P-41 Where the latest paired run has every lift equal to 0 or null and no case is `helped` or `hurt`, the skill Evals tab shall say "The skill changed no case outcome on this case set" instead of bare zeros. (US-4)
- P-42 The run detail of a paired run shall show a per-case table: case name, with outcome, without outcome, effect; opening a row shall show both arms' findings side by side per trial. The skill case list row (AC-23) shall show the case's effect from the latest paired run. (US-4)
- P-43 Skill runs stored before this feature (one arm) shall show "single arm" in history and run detail, with no lift and no effect. (US-4, US-5)
- P-44 Where the skill is disabled in the workspace, the server shall still run it, store "skill disabled at start" on the run, and the Run dialog and run detail shall say "This skill is disabled in real reviews - its body is still sent to the model in this eval" `[DEFAULT - confirmed]` (OD-16). (US-4)
- P-45 When two runs of the same skill are compared, the compare view shall show, in addition to AC-45/AC-61: base lift -> head lift and delta per metric; per-case effect changes (e.g. `helped -> hurt`, `absent`); a warning when the hosts differ ("Different host agents - lift is not a like-for-like comparison"), next to the AC-46 case-set warning; where one run is single-arm, lift columns shall show "-" with "older run has no without-skill arm". `[V]` (lift deltas, effect changes) (US-5)
- P-46 The Eval Dashboard shall have a Skills section listing every skill with at least one active case: name, host of the latest run, latest recall lift, helped / hurt counts, ran at, or "never run"; skills shall not be mixed into or ranked with the agent table `[DEFAULT - confirmed]` (OD-18). (US-3, US-4)
- P-47 Skill eval executions (both arms) shall not create or change `reviews`, `findings`, `agent_runs`, `run_skills`, `agent_skills` or `skills` rows, and shall not change skill statistics (extends AC-28). (US-4)

### Common
- P-48 Callout, estimate, run-all planning, pairing, effects and lift shall make no model call; opening any eval page shall make no model call. `[V]` (G5)
- P-49 New contract shapes shall be added identically to both `@devdigest/shared` copies, additively; existing fields keep their meaning (AC-64). `[V]` (sync test) (G5)
- P-50 `pnpm verify:l06` shall include the new pure tests for every `[V]` item and still exit 0 with no model key, no network and no Docker within NF-10 `[DEFAULT - confirmed]` (OD-19). `[V]` (US-6)

## Edge cases
- EC-1 Only one completed full run -> P-1 (no banner)
- EC-2 Base and head share no non-null metric -> P-3
- EC-3 Dataset changed between the two latest full runs -> P-6
- EC-4 Latest run is subset, failed or still running -> P-10
- EC-5 Tie on the largest delta -> P-2 (fixed order)
- EC-6 More than 5 regressed cases -> P-7 ("+N more")
- EC-7 Case renamed between runs -> P-7 (frozen name of head is shown; identity by case id)
- EC-8 History runs with null cost (provider without price) -> P-12 (excluded); all null -> P-13
- EC-9 Model changed since the last runs -> P-12, P-13 (history by current model only)
- EC-10 Estimate asked while a run is active -> P-14 (`run_active`)
- EC-11 Case added between estimate and start -> P-19
- EC-12 Run all with zero eligible owners -> P-21 (dialog says "Nothing to run", Confirm disabled)
- EC-13 Owner already running at confirm -> P-23 (skipped `run_active`)
- EC-14 Double click / two tabs confirming Run all -> P-28
- EC-15 Owner's key removed between plan and confirm -> P-23 (`skipped missing_api_key`)
- EC-16 One batch run hangs until timeout -> P-24 (timeout per execution, batch continues)
- EC-17 Server restart mid-batch -> P-29
- EC-18 Batch over 500 executions -> P-26
- EC-19 Skill with no linked agent in Run all -> P-21 (`no_host_agent`)
- EC-20 Host agent unlinked or deleted after the run -> accepted: no handling (run keeps its frozen host config; deleted agent: base AC-66 deletes nothing of a skill-owned run)
- EC-21 One arm of one case errors -> P-34, P-36
- EC-22 Recall null in one arm (only `must_not_flag` cases) -> P-35 (lift null)
- EC-23 With and without identical on every case -> P-41
- EC-24 Paired vs single-arm compare -> P-45
- EC-25 Different hosts in compare -> P-45
- EC-26 Skill disabled -> P-44
- EC-27 Skill run limit with arms (e.g. 60 cases x 1 trial = 120 executions) -> P-39
- EC-28 Model non-determinism makes `helped`/`hurt` noisy -> accepted: no handling (base L10; trials reduce it; shown counts are raw)
- EC-29 Provider prompt caching makes the second arm cheaper/faster -> accepted: no handling (extra-cost figure may be biased; OD-17 alternative reduces it)

## Inputs & provenance
| Input | Source | When missing / stale |
|---|---|---|
| Head / base runs for the callout | stored `eval_runs` of the owner (status, scope, dataset version, metrics, frozen config) | fewer than 2 full completed -> no banner (P-1) |
| Case outcomes for transitions | stored `eval_run_results` of both runs (case id, frozen name, outcome, trial) | case absent in one run -> not a transition (shown in compare as added/removed) |
| History for estimates | stored finished runs: cost, duration, cases, trials, arms, model, owner | none -> P-13 workspace fallback -> "none" |
| Active cases, trials, case ids for estimate | `eval_cases` (active) + user input in the Run dialog | no active case -> `no_active_cases` |
| API key presence | settings / secrets via the existing key check (AC-32) | missing -> `missing_api_key` (no model call) |
| Host agent for a skill | user pick in the skill Evals tab (linked agents); Run all: latest run's host if still linked, else first linked by name | none linked -> `no_host_agent` |
| Skill enabled flag | `skills.enabled` at start | disabled -> P-44 notice + flag |
| Arm findings, kept/dropped, cost | reviewer-core outcome per execution (as base) | error -> P-33/P-36; cost null -> P-38 |
| Batch membership | batch id stored on each batch run | lost only if runs are deleted with their owner (AC-66) |

## Cross-module interactions

```mermaid
sequenceDiagram
  participant UI as Client (Dashboard / Agent page / Evals tabs / Run dialog)
  participant EV as Eval module (estimate, runs, batch, scoring, callout)
  participant AG as Agents + Skills
  participant RC as reviewer-core
  participant DB as eval tables

  UI->>EV: overview(owner) 
  EV->>DB: latest + base full runs, per-case outcomes
  EV-->>UI: overview + callout (pure, P-8)
  UI->>EV: estimate(owner, trials, case_ids?, host?)
  EV->>DB: finished priced runs (owner+model, else model)
  EV->>AG: key check, host link, skill enabled
  EV-->>UI: estimate (no write, no model)
  UI->>EV: run-all plan
  EV-->>UI: per-owner plan + totals
  UI->>EV: run-all confirm {confirm: true}
  EV->>DB: one queued run per owner (frozen), batch id
  EV-->>UI: per-owner rows
  loop each batch run, one at a time
    loop each case x trial (x arm for skills)
      EV->>RC: frozen host config (+ skill block for arm with)
      RC-->>EV: findings, dropped, cost
      EV->>DB: result (with arm)
    end
    EV->>DB: run metrics (+ paired metrics, lift, effects)
  end
  UI->>EV: poll batch / run detail / compare
```

Contract shapes (field names and types; placement is the planner's call; additive only):
- `EvalCalloutCase` = `{ case_id: string; case_name: string }`
- `EvalCallout` = `{ base_run_id: string | null; head_run_id: string; kind: 'moved' | 'flat' | 'dataset_changed' | 'transitions_only'; metric: 'recall' | 'precision' | 'grounding_pass_rate' | null; direction: 'up' | 'down' | null; delta: number | null (signed, 0..1 scale); base_value: number | null; head_value: number | null; base_label: string | null; head_label: string; config_changes: { field: 'model' | 'strategy' | 'skills'; base: string; head: string }[]; dataset: { base: int | null; head: int }; regressed: EvalCalloutCase[]; fixed: EvalCalloutCase[]; errored: EvalCalloutCase[]; more: { regressed: int; fixed: int; errored: int } }`
- `EvalOwnerOverview` += `{ callout: EvalCallout | null }` (null for skills and when P-1 does not apply)
- `EvalEstimateQuery` = `{ trials?: int 1..5; case_ids?: string[]; host_agent_id?: string }`
- `EvalBlockReason` = existing `EvalSkipReason` values + `'too_many_executions' | 'no_host_agent'`
- `EvalRunEstimate` = `{ owner_kind: EvalOwnerKind; owner_id: string; host_agent_id: string | null; provider: Provider; model: string; cases: int; trials: int; arms: 1 | 2; executions: int; per_execution: { cost_usd: number | null; duration_ms: int | null }; cost_usd: number | null; duration_ms: int | null; basis: { source: 'owner_model' | 'model' | 'none'; runs_used: int }; blocking: { reason: EvalBlockReason; active_run_id: string | null } | null; notices: ('skill_disabled')[] }`
- `EvalRunCreateInput` += `{ estimate?: { cost_usd: number | null; duration_ms: int | null } }` (P-18; server recomputes, P-19)
- `EvalRunAllPlanRow` = `{ owner_kind: EvalOwnerKind; owner_id: string; owner_name: string; host_agent: { id: string; name: string } | null; action: 'start' | 'skip'; reason: EvalBlockReason | null; active_run_id: string | null; estimate: EvalRunEstimate | null }`
- `EvalRunAllPlan` = `{ rows: EvalRunAllPlanRow[]; totals: { owners_to_start: int; executions: int; cost_usd: number | null; cost_complete: boolean; owners_without_history: int; duration_ms: int | null }; max_executions: int; active_batch_id: string | null }`
- `EvalRunAllInput` = `{ confirm: true }`
- `EvalRunAllResult` = `{ batch_id: string; rows: { owner_kind: EvalOwnerKind; owner_id: string; owner_name: string; outcome: 'queued' | 'skipped' | 'error'; run_id: string | null; reason: EvalBlockReason | null; message: string | null }[] }`
- `EvalBatch` = `{ batch_id: string; started_at: string; active: boolean; runs: EvalRunSummary[] }`
- `EvalSkillEffect` = `'helped' | 'hurt' | 'no_effect_pass' | 'no_effect_fail' | 'error'`
- `EvalArm` = `'with' | 'without'`
- `EvalPairing` = `{ paired_cases: int; excluded_cases: int; with: EvalMetrics; without: EvalMetrics; lift: { recall: number | null; precision: number | null; grounding_pass_rate: number | null; cases_passed: int }; effects: { helped: int; hurt: int; no_effect_pass: int; no_effect_fail: int; error: int }; cost: { with_usd: number | null; without_usd: number | null; extra_per_case_usd: number | null } }`
- `EvalRunSummary` += `{ arms: 1 | 2; batch_id: string | null; estimate: { cost_usd: number | null; duration_ms: int | null } | null; host_agent: { id: string; name: string } | null; skill_disabled_at_start: boolean; pairing: EvalPairing | null }`
- `EvalExecutionResult` += `{ arm: EvalArm | null }` (null = agent run or legacy single-arm skill run)
- `EvalRunDetail` += `{ case_effects: { case_id: string; case_name: string; with: EvalCaseOutcome; without: EvalCaseOutcome; effect: EvalSkillEffect }[] }` (empty for agent and single-arm runs)
- `EvalCompare` += `{ skill: { base_lift: EvalPairing['lift'] | null; head_lift: EvalPairing['lift'] | null; lift_deltas: { recall: number | null; precision: number | null; grounding_pass_rate: number | null }; effect_changes: { case_id: string; case_name: string; base: EvalSkillEffect | 'absent' | 'single_arm'; head: EvalSkillEffect | 'absent' | 'single_arm' }[]; host_differs: boolean } | null }`
- `EvalWorkspaceDashboard` += `{ skills: { skill_id: string; name: string; cases_active: int; host_agent_name: string | null; last_full: EvalRunSummary | null }[] }`
- Storage meaning (not DDL): a result is identified by run + case + trial + arm; a run may carry a batch id, an estimate, the skill-disabled flag and its pairing summary. Routes (estimate, run-all plan/confirm, active batch) are the planner's call.

Cache / invalidation: estimate and plan are never cached server-side (cheap reads). Client: run start and batch confirm refresh active runs, the batch, the dashboard, and each started owner's overview/history; run end refreshes the same keys (callout comes with the overview).

## Non-functional
- NF-1 Model calls: callout, estimate, plan, pairing, lift = 0. A paired skill run makes exactly 2x the calls of the same single-arm run (NF-2 base).
- NF-2 Latency (local, no model, 500 runs in the workspace): overview with callout p95 <= 500 ms; estimate p95 <= 300 ms; run-all plan p95 <= 1 000 ms for 50 owners.
- NF-3 Limits: per run cases x trials x arms <= 100 (base NF-3); per batch <= 500 executions; one active batch per workspace; batch concurrency 1.
- NF-4 Estimate window: <= 10 owner runs, <= 20 workspace runs (P-12, P-13).
- NF-5 Timeout 120 s per execution, also per arm (base NF-5).
- NF-6 Accessibility WCAG 2.1 AA: callout is a polite live region with plain-text direction ("down 12.5 pt"); lift and effects use sign + text, not colour only; Run and Run-all dialogs trap focus, close with Esc and return focus; batch status changes announced politely; skill tiles have text labels for with / without / lift.
- NF-7 i18n: every new label in `client/messages/en/eval.json` (or `skills.json`); no hard-coded strings.
- NF-8 Contract sync test passes (P-49); `verify:l06` <= 60 s (base NF-10).

## Untrusted inputs
| Input | Reaches | Guard |
|---|---|---|
| Frozen case names in callout / effects / batch rows | UI | plain text (AC-72); callout sentence is built from templates + values, never from model text |
| Skill body (with arm) | model, compare UI | same untrusted wrapping as base skill injection (AC-71); plain-text diff (AC-72); not logged (AC-73); disabled-skill notice P-44 |
| Model findings of both arms | scoring, UI | grounding gate; plain text; logs carry counts, arm, ids only (AC-73) |
| Run-all confirm body | server | Zod literal `confirm: true`; eligibility re-checked server-side (P-23) |

## Open questions
None beyond the Open decisions table (OD-1..OD-19); no `[NEEDS CLARIFICATION]` markers remain.

## Traceability
| User story | Acceptance criteria |
|---|---|
| US-1 | P-1..P-10 |
| US-2 | P-11..P-19 |
| US-3 | P-20..P-29, P-46 |
| US-4 | P-30..P-44, P-46, P-47 |
| US-5 | P-43, P-45 |
| US-6 | P-48..P-50 |

| Goal | Acceptance criteria |
|---|---|
| G1 | P-1..P-10 |
| G2 | P-11..P-19, P-21 |
| G3 | P-20..P-29 |
| G4 | P-30..P-47 |
| G5 | P-48..P-50 + every `[V]` |

Verify set (`[V]`): P-2, P-3, P-4, P-5, P-6, P-7, P-8, P-10, P-11, P-12, P-13, P-14, P-21, P-22, P-23, P-26, P-31, P-33, P-34, P-35, P-36, P-37, P-38, P-39, P-45, P-48, P-49, P-50.

## Verification hints
- P-2..P-10: pure tests on the callout function with run fixtures: recall -0.125 vs precision +0.05 -> recall down 12.5 pt; tie order; all-null; < 0.005 -> flat; model change clause; different dataset versions -> `dataset_changed`; 7 regressed -> 5 names + "+2 more"; subset/failed/running ignored; LLM double that throws if called. UI: banner on agent page and Evals tab, "Open compare" opens the modal.
- P-11..P-14: pure tests on estimate math (8 cases x 2 trials x 2 arms = 32; averages from fixtures; null-cost runs excluded; fallback tier; `none`), blocking reason order. Route: estimate answers with no new row and no LLM call.
- P-15..P-19: component tests for the Run dialog (trials change updates executions and cost; no-history text; Start disabled on `run_active`); run detail shows estimated vs actual.
- P-20..P-29: pure tests on plan building (eligible / skipped rows, totals, `cost_complete`, cap 500), confirm without flag -> 422; service test with mock LLM: batch of 3 owners where one is already running -> 2 queued + 1 skipped; executions observed one run at a time; restart reaper fails queued batch runs; second confirm -> 409.
- P-30..P-39: service test with a scripted mock LLM (finds the bug only when the skill block is in the prompt) -> effect `helped`, recall lift +1.0; captured prompts of both arms differ only by the skill block; one arm error -> effect `error`, excluded count 1; cost null propagation; 30 cases x 2 trials -> 422 mentioning "twice".
- P-40..P-46: skill Evals tab tiles, zero-lift message, per-case table both arms, legacy run "single arm", compare lift deltas + host warning, dashboard Skills section.
- P-47: after a paired run, `reviews`, `findings`, `agent_runs`, `run_skills`, `agent_skills`, `skills` row counts unchanged (integration).
- P-49, P-50: vendor sync test; `cd server && pnpm verify:l06` green with Docker stopped and no keys.

## Amendments (2026-12-10, after cross-model plan review; plan rev 2)

These override the ACs and contract shapes above where they differ. Source: `plan.md` rev 2 "Spec amendments", accepted by the main session (review items #1-#8 in `cross-model-review.md`).

- **SA-1 (P-11, P-14, P-15, contract `EvalRunEstimate`)**: `provider: Provider | null; model: string | null` - null only when `blocking.reason = 'no_host_agent'`. P-14: reasons are chosen in the order `no_host_agent > no_active_cases > missing_api_key > run_active > too_many_executions`; the estimate always answers 200 (no 4xx for a blocking reason). P-15: "Start shall be enabled only when an estimate for the current trials, case ids and host is loaded, has no blocking reason and the estimate request did not fail."
- **SA-2 (P-18, P-19, contract `EvalRunCreateInput`)**: `estimate?: { cost_usd: number | null; duration_ms: int | null; executions: int }`. P-18: the run stores the quote as sent when `executions` equals the started run's executions; otherwise (P-19) the server stores an estimate recomputed for the started scope. Run all stores the estimate computed at admission.
- **SA-3 (P-23, P-26, P-27, P-28, P-29, contract `EvalBatch`)**: batch is persisted with per-owner outcome rows. `EvalBatchItem = { owner_kind; owner_id; owner_name; host_agent: { id: string; name: string | null } | null; outcome: 'queued' | 'skipped' | 'error'; reason: EvalBlockReason | null; message: string | null; run_id: string | null; executions: int; estimate: { cost_usd: number | null; duration_ms: int | null } | null }`. `EvalBatch = { batch_id; status: 'active' | 'done' | 'interrupted'; active: boolean; started_at; finished_at: string | null; max_executions: int; total_executions: int; items: EvalBatchItem[]; runs: EvalRunSummary[] }`. P-26: the cap is checked against the frozen inputs of the runs being created, in the same transaction. P-27: the panel shows the active batch, else the latest finished or interrupted batch, also after reload. P-28: one active batch per workspace is enforced by the database. P-29: the reaper also marks the active batch `interrupted`.
- **SA-4 (P-24, NF-5)**: "Each batch run has a runner deadline (executions x (120 s + 5 s) + 30 s); a run that exceeds it or throws is marked `failed` and the batch moves on. Limitation L-P1: the provider call of such a run cannot be cancelled and may overlap the next run."
- **SA-5 (contract `EvalRunSummary.host_agent`)**: `{ id: string; name: string | null }`; the name is frozen at start; legacy runs use the live name, null when the agent is deleted.
- **SA-6 (P-46, contract `EvalWorkspaceDashboard.skills`)**: each item = `{ skill_id; name; cases_active; host_agent_name: string | null (from the latest run, frozen); last_run: EvalRunSummary | null (latest finished, any scope); last_full: EvalRunSummary | null (latest finished full paired run, source of lift and helped/hurt) }`; "never run" only when `last_run` is null.
- **SA-7 (record of planner defaults G3-G5, G8)**: P-12 history runs with null duration are left out of the duration average only; P-38 extra cost per case divides by the run's `cases_total`; Run all uses trials = 1; the per-run execution limit answers 422 with code `too_many_executions` (was `validation_error`).
