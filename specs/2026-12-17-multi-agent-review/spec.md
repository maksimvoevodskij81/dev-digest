# Multi-Agent Review - Spec
Status: approved (2026-12-17; open items not marked DECIDED use their stated default)          Date: 2026-12-17          Source: `docs/lab7/l07-text.md` (L07 lab Part 1, "Частина 2 - Multi-Agent Review і живі статуси", Part 4, "Промти до лабораторної" for Multiagent Review, homework); caller brief 2026-12-17 (worktree A of a two-feature fan-out); code read: `server/src/modules/reviews/{routes,service,run-executor}.ts`, `server/src/platform/sse.ts`, `server/src/db/schema/{runs,reviews}.ts`, `server/src/modules/eval/scoring.ts`, `reviewer-core/src/review/run.ts`, `client/src/vendor/ui/{LiveLogStream.tsx,nav.ts}`, `client/src/app/repos/[repoId]/pulls/[number]/_components/*`, `client/src/lib/hooks/reviews.ts`. Design mockups ("DevDigest Design") are not available locally: no pixel details are specified here. The sister spec is `specs/2026-12-17-export-to-ci/spec.md` (worktree B).

## Problem & goals
One PR can hold security, performance and domain-rule problems at once. Several specialised agents cover more, but only if the product removes duplicates, shows where agents disagree, shows live progress per agent and does not hide the cost. Today the PR page offers "one agent or all agents" (`RunReviewDropdown`), the results are a flat per-agent list, and `multi_agent_runs` is an unused stub.

- G1 Pick any set of agents for a PR (quick picker on the PR page, full "Configure run" screen with a time and cost estimate from past runs) and start one multi-agent review.
- G2 Group the separate `agent_runs` of one start under one parent `multi_agent_runs` record, so the set can be shown, re-opened and measured as one run.
- G3 Show live per-agent status and a View trace link per agent; one agent failing never cancels the others.
- G4 Group similar findings across agents by place in the code and show where agents disagree, without losing any original finding or its author.
- G5 Define the per-finding agent attribution as a stable shared contract that Export to CI (feature B) reads.
- G6 Record a real "1 agent vs 3 agents" measurement on one PR, with the measured numbers, not a fitted 3x.

## Non-goals
- Compose Review drawer (curating findings before publishing a review): different feature, not part of this one.
- Changing the review engine (`reviewer-core`) or the grounding gate. Changing how `run-executor` prepares the diff, builds prompts or persists a review. (A changes only the agent loop: sequential -> parallel with a limit, NC-1 decided.)
- Per-Agent Stats / agent performance page and Memory (the "Learn" button is only a hook, see AC-30).
- Cancelling a whole multi-run with one click (single-run cancel `POST /runs/:id/cancel` stays as is).
- Publishing the merged result to GitHub, and anything that runs in CI: `agent-runner/`, any `ci` module or route, CI Runs page, agent CI tab (all feature B).
- A model call for grouping or conflict detection (grouping is pure code).
- Changing existing finding, review or run data semantics (additive only).

## User stories
- US-1 As a reviewer I can open a quick "Pick agents to run" picker on the PR page, tick agents and start a multi-agent review, so that I do not have to choose between "one" and "all".
- US-2 As a reviewer I can open "Configure run", choose a PR, tick agents and see an estimate of time and cost from past runs before I start, so that I know what the run will cost.
- US-3 As a reviewer I can watch each agent's live status (and its log) in its own column and open its trace, so that I see progress and can explain tokens, cost and the grounding decision.
- US-4 As a reviewer I can see that one agent failed while the others finished, so that a single error does not cost me the whole review.
- US-5 As a reviewer I can see similar findings from different agents collected in one group that still shows each author and original text, so that duplicates stop cluttering the list without losing information.
- US-6 As a reviewer I can see "Where agents disagree": for one code place, the verdict of each agent (including "did not flag"), and filter with "Show only conflicts", so that disagreements are visible.
- US-7 As a reviewer I can switch the results page between Columns and Tabs + detail, and in the detail see confidence, suggested fix and act with Accept, Dismiss, Learn and Turn into eval case, so that I can triage findings per agent.
- US-8 As a reviewer I can come back to the last multi-agent run of a PR and start another one, so that I do not lose results when I leave the page.
- US-9 As the feature B developer I can read, for every finding, which agent and which run produced it, through one stable contract, so that CI ingest attributes findings correctly.
- US-10 As the student/grader I can read a recorded measurement of the same PR reviewed by 1 agent and by 3 agents with the real numbers, so that cost and time of multi-agent review are known and not assumed.

## Acceptance criteria (EARS)

### Verified baseline (what exists vs what is missing)
Recorded so the planner does not rebuild what exists and does not trust the lesson text where the code differs. This is not an acceptance list.

| Piece | State in code (verified 2026-12-17) |
|---|---|
| `POST /pulls/:id/review` | EXISTS, but its body is only `{agentId}` or `{all:true}` (`RunRequest`). A chosen SET of agents cannot be passed. Rate limit 10/min. Returns `{pr_id, runs[{run_id, agent_id, agent_name}], reviews}`; no multi-run id. |
| `run-executor` | EXISTS: loads diff once, intent once, runs each agent with its own context, per-agent failure is isolated (a failed run is persisted `failed` and the loop continues). It runs agents ONE AFTER ANOTHER (a `for` loop with `await`), NOT in parallel. A pre-work failure (diff load) fails every queued run. |
| SSE + replay | EXISTS: `GET /runs/:id/events`, in-memory buffer replayed to late subscribers, ends on done. Buffer is lost on server restart; the persisted trace log is the fallback. |
| `run_traces` / trace route | EXISTS: `GET /runs/:id/trace` returns the single-document trace (config, stats incl. tokens in/out and `grounding` text such as "2/3 passed", prompt assembly, raw output, log). Dropped findings and the reason are in the trace LOG lines (`grounding dropped "<title>": <reason>`), not as a structured field. Cost is on `agent_runs.cost_usd`, not inside the trace document. |
| `RunTraceDrawer` | EXISTS, but lives under the PR page route folder and takes a run id; reusable by a second route (placement is the planner's job). |
| `LiveLogStream` | EXISTS in `client/src/vendor/ui`; `RunStatus` already feeds it from `useRunEvents(runIds)` (one `EventSource` per run). |
| `multi_agent_runs` | EXISTS as a stub: only `id, workspace_id, pr_id, ran_at`. Nobody reads or writes it. `agent_runs` has NO column that points to it. |
| Agent attribution on a finding | PARTIAL: the finding row has no agent field. The chain `findings.review_id -> reviews.agent_id + reviews.run_id -> agent_runs.agent_id` is filled by the executor today, but no API returns it flat, `reviews.agent_id` has no foreign key, and `agent_runs.agent_id` is set to null when the agent is deleted. |
| Finding grouping heuristic | PARTIAL, NOT "ready": only "same file (after removing leading `./` or `/`) + overlapping inclusive line ranges" exists, inside the eval scorer. There is NO text/substance similarity anywhere. |
| Pre-run cost/time estimate | MISSING for reviews. (An eval-run estimate exists in the eval module; it is a different thing.) Source data exists: `agent_runs.duration_ms`, `cost_usd`, `tokens_*`, `agent_id`, `status`. |
| Finding actions | EXISTS: `POST /findings/:id/accept`, `/dismiss`; "Turn into eval case" button exists on `FindingCard` (needs accepted or dismissed first). No "Learn" button in the UI; the `learn` action kind exists in the contract only. |
| Nav | `client/src/vendor/ui/nav.ts` has NO Multi-Agent Review entry. The i18n key `nav.multi-agent` already exists in `client/messages/en/shell.json`. |
| Run status values | `agent_runs.status` is created as `running` and ends `done`, `failed` or `cancelled`. There is no `queued`. |

### Picker on the PR page
- AC-1 The PR page shall replace the "Run review" dropdown (`RunReviewDropdown`: one agent or all) with a "Pick agents to run" picker that lists every agent with a checkbox, its model, and a "disabled" label for disabled agents. (US-1)
- AC-2 While no agent is ticked, the picker's start action shall be disabled; while N >= 1 agents are ticked, it shall read "Run multi-agent review (N)". (US-1)
- AC-3 When the user starts from the picker, the client shall send the ticked set of agents for this PR to the existing review route and shall not run any agent itself; the run shall appear in the PR's run history like any other run. (US-1)
- AC-4 The picker shall offer a link to the "Configure run" screen with the current PR and ticked agents preselected. (US-1, US-2)
- AC-5 If the PR is merged or closed, then the picker shall keep showing the existing warning and still allow the run (current behaviour of `RunReviewDropdown`). (US-1)

### Configure run
- AC-6 The Multi-Agent Review area shall be reachable from the left sidebar and shall show the "Configure run" screen with: a PR selector, one checkbox per agent, a per-agent estimate, a total estimate and the button "Run multi-agent review (N)". (US-2)
- AC-7 The per-agent estimate shall be computed from that agent's past completed local runs (`status = done`): the mean duration and the mean cost of its last N runs (N: see NC-3), and shall show how many runs it is based on. (US-2)
- AC-8 If an agent has no past completed run, then its estimate shall read "no history" and shall be left out of the total, and the total shall be marked "partial". (US-2)
- AC-9 If a past run has an unknown cost (null), then the cost shall be shown as unknown ("-"), never as $0.00, and the total shall be marked "partial". (US-2)
- AC-10 The total estimate shall show time, cost and the number of agents, and its time shall be estimated for parallel execution with the concurrency limit of NC-1 (the longest agent per wave, not the sum); the cost total stays the sum. (US-2)
- AC-11 If the selected PR has no stored changed files yet, then the screen shall warn that the diff is not loaded and shall not start a run that would silently review an empty diff. (US-2, EC-6)
- AC-12 When the user starts a run from "Configure run", the app shall navigate to the results page of the new multi-run. (US-2, US-3)

### Multi-run grouping (service + API)
- AC-13 When a multi-agent review is started, the server shall create ONE `multi_agent_runs` record for the PR and shall link every `agent_runs` row of this start to it; an `agent_runs` row shall belong to at most one multi-run, and runs not started this way (single-agent runs, CI runs) shall have no multi-run. (US-8, G2)
- AC-14 The review route shall accept a chosen set of agents (additive field; existing `agentId` and `all` bodies shall keep working unchanged) and its response shall additionally return the multi-run id. (US-1, G2)
- AC-15 The server shall expose a read of one multi-run (its PR, start time, per-agent run id, agent id and name, status, duration, tokens in/out, cost, findings count, grounding text and error text) and a read of the latest multi-run of a PR; a multi-run status shall be derived: `running` while any run runs, `done` if at least one run is done, `failed` if every run failed or was cancelled. (US-3, US-4, US-8)
- AC-16 If the set of agents is empty, contains an unknown agent, or exceeds the limit in NC-4, then the server shall reject the request with a readable validation error (HTTP 422) and shall create no run and no multi-run. (US-1)
- AC-17 The multi-run reads shall be scoped to the workspace; a multi-run of another workspace shall be reported as not found. (G2)

### Results page: live status, columns, trace
- AC-18 The results page shall have a switch with two modes, "Columns" and "Tabs + detail", and shall keep the chosen mode when the user reloads the page. (US-7)
- AC-19 In Columns mode, the page shall show one column per agent of the multi-run; the column header shall show the agent name, its status (`queued`, `running`, `done`, `failed`, `cancelled`), cost and duration once known. (US-3)
- AC-20 While an agent's run is not finished, its column status shall follow the run: an agent that has not started yet shall show `queued`, an agent that is working shall show `running`, and the status shall change to its final value without a page reload. (US-3)
- AC-21 Each column shall show the live log of its run through the shared `LiveLogStream` (events from the existing SSE stream), and when the run is already finished or the stream buffer is gone, the column shall show the log stored in the run's trace. (US-3)
- AC-22 Each column shall have a "View trace" link that opens the existing run trace drawer for that run. The drawer shall show for that run: tokens in and out, the cost, and the grounding gate decision (the kept/total text and every dropped finding with its reason). (US-3, G3)
- AC-23 If one agent's run fails or is cancelled, then its column shall show `failed` (or `cancelled`) with the error text and its View trace link, and the other columns shall continue and finish normally. (US-4, G3)
- AC-24 If a run was deleted from the PR run history, then its column shall show "run deleted", without a View trace link, and the page shall not fail. (EC-14)
- AC-25 When the user opens the results page of a multi-run that is already finished, the page shall be built from stored data only (runs, reviews, findings, traces) and shall not need the SSE stream. (US-8)

### Tabs + detail
- AC-26 In Tabs + detail mode, the page shall show one tab per agent (with its status) and, for the active tab, the list of that agent's original findings; selecting a finding shall show its detail. (US-7)
- AC-27 The finding detail shall show the confidence (0..1, from the finding), the suggested fix (when the finding has one; otherwise a clear "no suggested fix"), severity, category, file and lines, and the rationale. (US-7)
- AC-28 The finding detail shall offer Accept and Dismiss, which shall use the existing finding actions, and the finding's state (accepted / dismissed) shall be visible in the list and in the detail. (US-7)
- AC-29 The finding detail shall offer "Turn into eval case" with the same behaviour as on the PR page finding card (disabled with an explanation until the finding is accepted or dismissed). (US-7)
- AC-30 The finding detail shall show a "Learn" button as a hook for the later Memory feature; in this feature it shall not store anything (see NC-5). (US-7)
- AC-31 If an agent's run failed or has no review, then its tab shall show its error or "no findings yet", not an empty list that looks like "no problems". (US-4)

### Finding grouping and "Where agents disagree"
- AC-32 The server (or a pure function it owns) shall group findings of one multi-run into groups: two findings belong to the same group when their files are equal (after removing a leading `./` or `/`), their inclusive line ranges overlap, and their substance is similar (rule: NC-2; the same rule groups agent and external findings of one pull request, read by `GET /pulls/:id/finding-groups` and shown on the PR page as "Found by more than one reviewer"); grouping shall be transitive (single-link) and deterministic: the same input shall always give the same groups and the same order. (US-5, G4)
- AC-33 Grouping shall not change, merge, delete or re-write any stored finding: every original finding (title, rationale, suggestion, severity, confidence, lines) shall stay available unchanged, and each group member shall carry its attribution (AC-39). (US-5, G4)
- AC-34 The "Where agents disagree" block shall list the groups of the multi-run; each group shall show its file and merged line range, and for EVERY agent of the multi-run one verdict cell: the agent's finding with severity (and its count when it has several in the group), or "did not flag". (US-6)
- AC-35 The verdict "did not flag" shall be shown only for an agent whose run finished with `done`; for an agent whose run failed or was cancelled, the cell shall read "no result (failed)" and shall not count as "did not flag". (US-6, US-4)
- AC-36 A group shall be marked a conflict when at least one agent with a finished run flagged it and at least one other agent with a finished run did not flag it, or when the agents' severities in it differ (NC-6). (US-6)
- AC-37 The block shall have a "Show only conflicts" toggle: when on, only conflict groups are listed; when no group is a conflict, the block shall say so instead of showing an empty list. (US-6)
- AC-38 When the user opens a group, the page shall show each member finding's agent name and its original title and rationale. Where the multi-run has fewer than 2 agents with a finished run, the block shall say that disagreement needs at least two agents instead of showing groups. (US-5, US-6)

### Attribution contract (owned by A, read by B)
- AC-39 The server shall return, for every finding of a multi-run, an attribution object with the fields `finding_id` (string), `review_id` (string), `run_id` (string), `agent_id` (string or null), `agent_name` (string or null) and `source` (`local` | `ci`); it shall be part of an additive shared contract identical in both vendor copies, and it shall be kept unchanged through grouping. (US-9, G5)
- AC-40 For every finding persisted by a multi-run of this feature, `run_id` and `agent_id` shall be set while the agent exists; if the agent was deleted later, then `agent_id` shall be null and the UI shall show "deleted agent" while the trace and the finding text stay readable. (US-9, EC-8)
- AC-41 The attribution contract shall be documented in this spec's "Cross-module interactions" section as the ONLY thing feature B may read from A, and feature A shall not rename or remove its fields after merge (additive changes only). (US-9, G5)

### Return and re-run
- AC-42 When the user opens the Multi-Agent Review area for a PR that has a previous multi-run, the page shall show the latest multi-run of that PR with its results, and a "Start new review" button that opens "Configure run"; opening the area shall not by itself start a run. (US-8)
- AC-43 If the PR has no multi-run yet, then the area shall show the "Configure run" screen. (US-8)
- AC-44 The PR page shall offer a link from a PR's multi-agent runs to the results page of the multi-run (from the run history or the picker area). (US-8)

### Measurement (1 agent vs 3 agents)
- AC-45 A measurement record shall be saved in this spec folder (`measurement.md`), written from real runs: the same PR and the same head commit SHA, once with 1 agent and once with 3 agents. For each run it shall list the `agent_runs` ids, agent names, models, tokens in/out, cost in USD (or "unknown" when null), duration, findings count and grounding text; and for the totals the measured ratios (tokens, cost, wall-clock) of 3 agents against 1 agent. (US-10, G6)
- AC-46 The measurement shall state the real numbers without adjusting them to an expected 3x or "3-4x", shall name the factors that can move the ratio (shared diff and intent preparation, provider caching, different answer length, sequential execution), and shall say how many repeats were done. (US-10, G6)

## Edge cases
- EC-1 One of three agents fails (for example the provider key is missing) -> AC-23, AC-31, AC-35.
- EC-2 All agents fail -> AC-15 (multi-run `failed`), AC-23.
- EC-3 Diff load fails before any agent starts (every queued run fails) -> AC-15, AC-23.
- EC-4 No agent ticked -> AC-2, AC-16.
- EC-5 A disabled agent is ticked -> accepted: allowed, as today (the picker lists every agent with a "disabled" label; "Run all" semantics are not used).
- EC-6 The PR was just synced and has no stored files (reviewing it returns 0 findings and "approve") -> AC-11.
- EC-7 The server restarts during a run (the boot reaper marks the run failed) -> AC-25, AC-23.
- EC-8 An agent is deleted after the run -> AC-40.
- EC-9 Very many findings (hundreds) -> accepted: no handling beyond a scrolling list (NF-3 bounds the grouping time).
- EC-10 One agent has several overlapping findings in the same place -> AC-34 (count in the cell), AC-32.
- EC-11 No two agents overlap anywhere -> AC-37 (empty state), AC-38.
- EC-12 Only one agent selected -> AC-38.
- EC-13 The PR head moved after the run (the run is stale) -> accepted: no handling (the existing PR "needs review" status already shows it).
- EC-14 A run was deleted from the run history (delete also removes its review) -> AC-24.
- EC-15 An agent has no history for the estimate -> AC-8.
- EC-16 A past run has unknown cost -> AC-9.
- EC-17 Reload while runs are in progress (SSE buffer present) or after a server restart (buffer gone) -> AC-20, AC-21, AC-25.
- EC-18 The user clicks start twice -> accepted: two multi-runs, as two single runs are possible today; the start button is disabled while the start request is in flight (AC-2).
- EC-19 A finding spans lines in two groups (chain overlap) -> AC-32 (transitive single-link).
- EC-20 Findings of kinds other than `finding` (secret_leak, lethal_trifecta, phantom, hook) -> NC-7.

## Inputs & provenance
| Input | Source | When missing |
|---|---|---|
| Agent list (name, model, enabled) | existing agents API | Picker shows "No agents yet" with a link to Agents |
| Selected agents, selected PR | user input in the picker / Configure run | Start disabled (AC-2) |
| Past runs for the estimate (duration, cost, agent id, status) | `agent_runs` (source `local`, status `done`) | "no history" (AC-8); null cost -> unknown (AC-9) |
| Multi-run record and its runs | `multi_agent_runs` + link on `agent_runs` (new) | Page shows Configure run (AC-43); unknown id -> not found |
| Live events | SSE `GET /runs/:id/events` (in-memory buffer) | Fall back to the stored trace log (AC-21) |
| Final per-agent numbers | `agent_runs` (status, duration, tokens, cost, findings count, grounding, error) | Show "-" for unknown values; cost never $0.00 for null |
| Trace (prompt assembly, tokens, log with grounding decisions) | `run_traces` via `GET /runs/:id/trace` | "View trace" shows a not-found state; deleted run -> AC-24 |
| Findings (all fields incl. confidence, suggestion, accepted/dismissed) | `reviews` + `findings` via `GET /pulls/:id/reviews` | Tab shows error / "no findings yet" (AC-31) |
| Attribution (finding -> review -> run -> agent) | `reviews.agent_id`, `reviews.run_id`, `agent_runs.agent_id`, `agent_runs.source` | `agent_id` null -> "deleted agent" (AC-40) |
| Measurement numbers | real runs on one PR, read from `agent_runs` | Unknown values written as "unknown" (AC-45) |

## Cross-module interactions

```mermaid
sequenceDiagram
  participant UI as Client (picker / Configure run / results)
  participant MR as Multi-run service (new)
  participant RV as Reviews: POST /pulls/:id/review + run-executor (existing)
  participant BUS as SSE runBus (existing)
  participant DB as Postgres (multi_agent_runs, agent_runs, reviews, findings, run_traces)
  UI->>MR: start (pr_id, agent_ids[])
  MR->>DB: create multi_agent_runs row
  MR->>RV: run the chosen agents (one diff + intent prep, one context per agent)
  RV->>DB: agent_runs rows (linked to the multi-run), reviews, findings, traces
  MR-->>UI: multi_run_id + runs[{run_id, agent_id, agent_name}]
  UI->>BUS: one SSE stream per run (replay first)
  BUS-->>UI: events -> live status + LiveLogStream per column
  UI->>MR: GET multi-run (status, numbers per run)
  UI->>RV: GET /runs/:id/trace (View trace), GET /pulls/:id/reviews (findings)
  Note over UI: grouping + "Where agents disagree" computed from stored findings + attribution
```

Contract shapes (additive, identical in `server/src/vendor/shared/` and `client/src/vendor/shared/`; names are indicative, the planner fixes them):

- Review start body, additive: `agent_ids?: string[]` next to the existing `agentId?`, `all?`. Response, additive: `multi_run_id?: string`.
- `FindingAttribution` (the contract A owns and B reads): `{ finding_id: string, review_id: string, run_id: string, agent_id: string | null, agent_name: string | null, source: 'local' | 'ci' }`.
- `MultiRun`: `{ id: string, pr_id: string, ran_at: string, status: 'running' | 'done' | 'failed', runs: MultiRunRun[] }`; `MultiRunRun`: `{ run_id, agent_id: string | null, agent_name: string | null, status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled', error: string | null, duration_ms: number | null, tokens_in: number | null, tokens_out: number | null, cost_usd: number | null, findings_count: number | null, grounding: string | null }`.
- `FindingGroup`: `{ file: string, start_line: number, end_line: number, is_conflict: boolean, members: { attribution: FindingAttribution, finding: <existing finding shape> }[], verdicts: { agent_id: string | null, agent_name: string | null, run_status, verdict: 'flagged' | 'did_not_flag' | 'no_result', max_severity?: Severity, count: number }[] }`.
- Estimate (Configure run): per agent `{ agent_id, sample_size: number, mean_duration_ms: number | null, mean_cost_usd: number | null }`; total `{ duration_ms, cost_usd, partial: boolean }`.
- The B-facing rule: the chain `finding -> review (agent_id, run_id) -> agent_run (agent_id, source, multi_agent_run_id nullable)` stays valid for CI-ingested findings too (`source = 'ci'`, multi-run null). If B's artifacts do not carry findings, B stores counts only and attribution is simply absent (B's AC-44).

Cache and invalidation (client): the multi-run read, the PR runs list and the PR reviews list follow the existing React Query keys (`["pr-runs", prId]`, `["reviews", prId]`); a finished multi-run invalidates the reviews prefix once, as the PR page does today.

### Ownership and boundaries (fan-out)
Boundaries, not a task list; file-level planning is the planner's job.

Feature A owns (new or exclusively changed by A):
- Server: `server/src/modules/reviews/run-executor.ts` (agent loop -> parallel with limit 3, NC-1) and its tests; a new `multi-agent` module (routes, service, repository, helpers, tests) under `server/src/modules/`; the additive change to the review start route and its request contract; the schema file `server/src/db/schema/runs.ts` (link from `agent_runs` to `multi_agent_runs`, extra columns on `multi_agent_runs` if needed) and the NEW migration it generates; a NEW shared contract file (attribution, multi-run, group, estimate) in BOTH vendor copies; the server tests for all of that (`*.it.test.ts` for anything touching Postgres).
- Client: the PR page picker (`PrDetailHeader` usage and the `RunReviewDropdown` folder under `client/src/app/repos/[repoId]/pulls/[number]/_components/`); a new Multi-Agent Review route with Configure run and results page; reuse of `RunTraceDrawer`, `LiveLogStream` and `TurnIntoEvalButton` (moving a reused component to a shared components folder is allowed and is A's job); a new hooks file for multi-agent in `client/src/lib/hooks/`; new i18n files (for example `messages/en/multiAgent.json`) and edits to `messages/en/prReview.json`; the client tests.
- This spec folder: `spec.md`, later `plan.md`, `verification.md`, `measurement.md`.

Feature A must NOT change: `agent-runner/`, any server or client `ci` module or route, the CI Runs page, the agent editor CI tab, `server/src/db/schema/ci.ts`, `reviewer-core/` (engine and grounding gate), existing migration files, existing contract files other than the additive `RunRequest` field (NC-8).

SHARED with feature B (both may change; keep edits minimal and additive; re-check after A merges):
1. `client/src/vendor/ui/nav.ts` (sidebar `NAV` entries and `SHORTCUTS`; A adds the Multi-Agent Review entry, B adds the CI Runs entry). The labels `nav.multi-agent` and `nav.ci-runs` already exist in `client/messages/en/shell.json`; if either feature edits that file it is shared too. Consumers that read `NAV` (`client/src/components/app-shell/hooks/useShellCommands.ts`, `useGlobalShortcuts.ts`, `vendor/ui/shell/Sidebar.tsx`) are not to be edited by A.
2. `server/src/vendor/shared/contracts/*` and `client/src/vendor/shared/contracts/*`: both copies, identical, additive only (guard: `server/test/vendor-shared-sync.test.ts`). The shared barrel `index.ts` in both copies only if an export is really needed; prefer importing the new contract by its file path.
3. `server/src/modules/index.ts` (module registry: one line per feature).
4. `client/src/lib/hooks/index.ts` (hook barrel) and `client/src/lib/api.ts` (HTTP client): minimal additive edits only.
5. `server/src/db/migrations/` numbering and `meta/_journal.json`: both features may add a migration; A merges first, B regenerates its migration on the new base; nobody edits an existing migration.

Merge order (fixed): A merges FIRST (it adds the attribution contract that B's ingest reads); `agent-runner/` merges before both. After A merges, B rebases, resolves only the expected conflicts in the shared files above and re-runs its checks. Navigation is re-checked separately after A merges.

## Non-functional
- NF-1 A column status shall reflect a server-side status change within 4 s (SSE event, or the existing 4 s polling of the runs list as fallback).
- NF-2 The multi-run read and the grouping for 3 agents with 100 findings each shall finish in 500 ms at the 95th percentile on a local database (grouping itself under 50 ms for 300 findings; pure code, no model call, no network call).
- NF-3 The results page shall open at most one SSE connection per run of the multi-run, and the number of agents per start shall not exceed the limit in NC-4 (browsers allow about 6 HTTP/1.1 connections per host; other requests must not starve).
- NF-4 Accessibility: WCAG 2.1 AA; status shall not be shown by colour alone (text or icon too); the mode switch, tabs, the "Show only conflicts" toggle and the agent checkboxes shall be keyboard operable and have accessible names; status changes shall be announced in a polite live region.
- NF-5 The estimate shall be computed from the last N runs of each agent (NC-3) with one database query for all selected agents, not one per agent.
- NF-6 The start route keeps its rate limit of 10 requests per minute; a rejected start (limit exceeded) shall show a readable message.
- NF-7 No secret (API keys) shall appear in any new response, log line or trace field (existing run logging rules stay).
- NF-8 Adding the multi-run link shall not change the output of existing endpoints (`/pulls/:id/runs`, `/pulls/:id/reviews`) for single-agent runs; existing contract fields keep their meaning.

## Untrusted inputs
| Input | Reaches | Guard required |
|---|---|---|
| Finding title, rationale, suggestion (model output) | UI (columns, tabs, group members, drawer) | Render as text or through the existing sanitising `Markdown` primitive; never as raw HTML; the "suggested fix" is shown, never executed or applied automatically |
| Agent names and models | UI | Escaped text; show "deleted agent" for null |
| PR diff, title, body | The model (existing prompt assembly with untrusted wrapping) | Unchanged; A adds no new path from PR text to a model. Grouping and conflict detection use no model |
| Run log lines (include diff-derived text and grounding reasons) | `LiveLogStream`, drawer | Render as text (the primitive already does); no HTML |
| Estimate inputs (`agent_runs` numbers) | UI | Numbers only; null shown as unknown |
| Agent id list in the start request | Server | Validate as ids of agents in the caller's workspace; reject others (AC-16, AC-17) |

## Open questions
- NC-1 DECIDED 2026-12-17 (Maksym): make `run-executor` run the chosen agents in parallel with a concurrency limit of 3 (agents above the limit wait and show `queued`). Diff and intent are still loaded once before the agents start; per-agent failure stays isolated (one failed run does not stop the others). `server/src/modules/reviews/run-executor.ts` becomes A-owned.
- NC-2 Similar substance (decided, measured on three real sets): same file and overlapping inclusive lines, and the share of one finding's title words (3+ letters, lower case) found in the other's title + rationale is at least `TITLE_SHARE_MIN = 0.55`. Two agent findings, or two external ones: both directions must reach 0.55 (the smaller counts). An agent finding and an external one (a comment's title is only the start of its prose): the share of the agent title found in the comment must reach 0.55. A title with no words never matches. Category is not used. Known miss: the same bug in very different words stays two cards; a wrong merge would hide a problem, so the value is not lowered.
- NC-3 [NEEDS CLARIFICATION: how many past runs feed the estimate per agent? (default: mean of the last 10 completed local runs of that agent)]
- NC-4 [NEEDS CLARIFICATION: the maximum number of agents per multi-agent start. (default: 5; if more than 5 are needed the planner must multiplex SSE streams because of the browser connection limit)]
- NC-5 [NEEDS CLARIFICATION: what must "Learn" do now? The Memory feature is a later homework. (default: the button is shown but disabled with the hint "Available with Memory", and stores nothing)]
- NC-6 [NEEDS CLARIFICATION: exact definition of "conflict" in "Where agents disagree". (default: AC-36: at least one finished agent flagged and at least one finished agent did not, OR severities differ among agents that flagged)]
- NC-7 [NEEDS CLARIFICATION: do findings of kind `secret_leak`, `lethal_trifecta`, `phantom`, `hook` take part in grouping? (default: only kind `finding` is grouped; other kinds are shown in their agent's column/tab as normal findings and are never "did not flag" targets)]
- NC-8 [NEEDS CLARIFICATION: pass the agent set through an additive field on the existing review route (default; response also returns the multi-run id) or through a new multi-run start route that calls the review service? The lesson says "UI only passes the selected set to `POST /pulls/:id/review`", which the current body cannot express.]
- NC-9 [NEEDS CLARIFICATION: where does the Multi-Agent Review page live and what is the sidebar link? Configure run has a PR selector, so it need not be tied to one repo. (default: a repo-scoped route reachable from the nav entry with `:repoId`, e.g. `/repos/:repoId/multi-agent`; the exact path goes into `nav.ts`, a shared file)]
- NC-10 [NEEDS CLARIFICATION: which fields does feature B need from the attribution to map ingested findings? (default: exactly the six fields of AC-39; B's own open question says artifacts may carry counts only)]
- NC-11 [NEEDS CLARIFICATION: how many repeats and which three agents for the measurement (AC-45)? The lesson names security, stack-specific and conventions agents. (default: those three on one demo PR, 1 run per arm, repeats stated; a second run only if the first is clearly an outlier, reported either way)]
- NC-12 [NEEDS CLARIFICATION: the design mockups are not available locally. Details such as exact labels, the position of the "Where agents disagree" block and the logs toggle inside a column are taken from the lesson text only. (default: place the block on the results page in both modes and follow the labels quoted in this spec)]

## Traceability
| US | AC |
|---|---|
| US-1 | AC-1, AC-2, AC-3, AC-4, AC-5, AC-14, AC-16 |
| US-2 | AC-4, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12 |
| US-3 | AC-12, AC-15, AC-19, AC-20, AC-21, AC-22 |
| US-4 | AC-15, AC-23, AC-31, AC-35 |
| US-5 | AC-32, AC-33, AC-38 |
| US-6 | AC-34, AC-35, AC-36, AC-37, AC-38 |
| US-7 | AC-18, AC-26, AC-27, AC-28, AC-29, AC-30 |
| US-8 | AC-13, AC-15, AC-25, AC-42, AC-43, AC-44 |
| US-9 | AC-39, AC-40, AC-41 |
| US-10 | AC-45, AC-46 |

| Goal | AC |
|---|---|
| G1 | AC-1..AC-12, AC-14, AC-16 |
| G2 | AC-13, AC-14, AC-15, AC-17 |
| G3 | AC-19..AC-24 |
| G4 | AC-32..AC-38 |
| G5 | AC-39, AC-40, AC-41 |
| G6 | AC-45, AC-46 |

## Verification hints
Commands (run in each package touched; AGENTS.md: typecheck + unit tests before "done"):
- `server/`: `pnpm typecheck`; unit `pnpm exec vitest run --exclude '**/*.it.test.ts'`; integration (needs Docker; on Colima use `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test`); contract sync `pnpm exec vitest run test/vendor-shared-sync.test.ts`.
- `client/`: `pnpm typecheck`; `pnpm test` (one file: `pnpm exec vitest run <path>`); open the new page in a browser once (INSIGHTS: a new contract VALUE import can break `next dev` while tests stay green).
- `reviewer-core/`, `agent-runner/`, `e2e/`, `mcp-server/`: not touched; `git diff --name-only main...HEAD` shall show no path under `agent-runner/`, `reviewer-core/`, any `ci` module or the CI pages.
- Fan-out check (lesson Part 1): `git -C ../devdigest-review diff --name-only` and `git -C ../devdigest-ci diff --name-only` overlap only in the shared files listed above; the two sessions use different local databases and ports.

| AC | How to observe |
|---|---|
| AC-1, AC-2, AC-3, AC-4, AC-5 | Client component test of the picker (labels, disabled state, "(N)", request body); PR page in the browser |
| AC-6..AC-12 | Client test of Configure run with fake history (no history, null cost, partial total); browser; AC-11 on a freshly synced PR (INSIGHTS: no `pr_files` until the PR is opened) |
| AC-13, AC-14, AC-16, AC-17 | Server `*.it.test.ts`: start with 3 agents -> one `multi_agent_runs` row, 3 linked `agent_runs`; empty/unknown/over-limit set -> 422; other workspace -> 404; old `{agentId}` and `{all:true}` bodies still work |
| AC-15 | Server integration test of the multi-run read for running / done / all-failed |
| AC-18..AC-25 | Client tests of both modes with a mocked SSE source; browser run of 3 agents where one has no API key; reload mid-run and after server restart |
| AC-22 | Open View trace on a finished run: tokens, cost, "x/y passed" and dropped-finding log lines with reasons are visible |
| AC-26..AC-31 | Client tests of the detail panel; the existing finding actions endpoints; "Turn into eval case" test reused from the PR page |
| AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38 | Unit tests of the pure grouping and verdict functions (overlap, chain, same-agent duplicates, failed agent, deterministic order); originals compared before/after; browser on the three-agent demo PR |
| AC-39, AC-40, AC-41 | Server test of the attribution payload; delete an agent and re-read; contract sync test; B's ingest test reads the same shape |
| AC-42, AC-43, AC-44 | Client test and browser: leave and return, "Start new review" |
| AC-45, AC-46 | `measurement.md` exists; its `agent_runs` ids and numbers match the database; no ratio is stated without the underlying numbers |
