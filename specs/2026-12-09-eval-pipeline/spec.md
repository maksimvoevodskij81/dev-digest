# Eval Pipeline for DevDigest - Spec
Status: approved (user, 2026-12-09)          Date: 2026-12-09          Source: `docs/lab6/l06-hw.md` (L06 homework: user scenarios, "Можлива реалізація", acceptance criteria, `pnpm verify:l06`, extras); designs `specs/2026-12-09-eval-pipeline/design/01.png`..`07.png`; caller brief 2026-12-09 (scope: all required items + extras Compare/Promote, Trends, Case Editor, Skill evals); template `server/src/db/schema/eval.ts`, `contracts/knowledge.ts` (Eval*), `contracts/eval-ci.ts`, `client/messages/en/eval.json`

## Problem & goals
When a user changes an agent's system prompt, model or linked skills, there is no way to tell whether
the agent got better or worse: the only signal is reading new reviews by hand. Accepted and dismissed
findings already hold the user's judgement, but nothing turns them into a repeatable test. The Eval
Pipeline turns that judgement into a fixed set of cases in Postgres, runs an agent (or a skill) on
the same frozen set, scores the result with pure code, and shows the metrics over time.

- G1 Build the dataset from real judgement: an accepted finding becomes a `must_find` case, a dismissed finding becomes a draft `must_not_flag` case; both can be previewed and edited before saving; manual cases can be written in a Case Editor.
- G2 Reproducible runs: every run freezes the case set, the agent config version (system prompt, model, strategy, skill versions) and the model, so editing anything later never changes a finished or running run.
- G3 Mechanical, explainable scoring: recall, precision and grounding pass rate (with the count of invalid citations) per run and per case, computed by code from "same file + overlapping line range", with no model call in scoring.
- G4 See and compare: Evals tab in the agent editor, Eval Dashboard in the sidebar, run history, trend chart, side-by-side compare of two runs with the system-prompt diff, and Promote of a better version.
- G5 Provable without a model: `pnpm verify:l06` in `server/` proves scoring, snapshot isolation and contract sync with no model and no network.

## Non-goals
- LLM-as-judge or any semantic scoring of the explanation text. If added later it is a separate metric, never part of recall (homework note).
- Homework extra "eval of own skill in `evals/skills/<skill>/`" (the `evals/` package from the lab) - out of scope.
- Homework extra "hard gate before git push" (command hook) - out of scope.
- Running evals in CI / GitHub Actions for product agents (the lab's `evals/` CI stays as is).
- Agent editor tabs "Stats" and "CI" seen in design 05 - not part of this feature.
- Automatic case creation without the user (every case is saved by an explicit user action).
- Scheduling runs (cron, on every agent save). Runs start only by a user click.
- Importing/exporting datasets between workspaces.
- Statistical significance tests; trials give a simple count, not confidence intervals.

## User stories
- US-1 As a reviewer I can turn an accepted finding into a `must_find` eval case from the finding card, preview and edit it, then save it, so that a real bug becomes a regression test.
- US-2 As a reviewer I can turn a dismissed finding into a draft `must_not_flag` case and confirm it, so that a known false positive becomes a regression test.
- US-3 As an agent author I can see the list of an agent's eval cases in the agent editor (Evals tab), open one, edit its name, diff, expectations and notes, and delete it, so that I keep the dataset correct.
- US-4 As an agent author I can write a case by hand in the Case Editor (paste a diff, choose expectation, file and line range), so that incidents the agent never found get into the dataset.
- US-5 As an agent author I can run the agent on its frozen case set (all cases, or one case) and follow the run status, so that I test the current config.
- US-6 As an agent author I can see recall, precision, grounding pass rate, the number of invalid citations, passed cases, cost, model, prompt version and dataset version of every run, and the result of every case, so that I know what changed and why.
- US-7 As an agent author I can open the run history, select two runs and compare them (metric deltas, per-case changes, system-prompt diff), and promote the version of one run to be the agent's current config, so that I keep the better prompt.
- US-8 As an agent author I can see a trend chart of recall, precision and grounding per run with a tooltip (model, prompt version, dataset version, cost, trials), with an explicit warning when points use different case sets, so that I see direction over time without false comparisons.
- US-9 As a workspace user I can open the Eval Dashboard from the left sidebar and see every agent's latest metrics and the recent runs of all agents with their status, and start runs for all agents, so that I watch quality in one place.
- US-10 As a skill author I can keep eval cases on a skill (Evals tab in the skill editor) and run them, so that I see whether a skill change helps or hurts.
- US-11 As the student/grader I can run `cd server && pnpm verify:l06` and get a green result without any model key, so that the pipeline is proven mechanically.
- US-12 As the student/grader I can run the sensitivity sequence (baseline -> changed prompt -> deliberately bad prompt) on at least 8 curated cases and see the metrics react, so that the eval is proven to measure something.

## Acceptance criteria (EARS)

### Case from a finding (FindingCard)
- AC-1 The finding card on the PR page shall show a "Turn into eval case" action next to Accept / Dismiss / Learn (design 01). (US-1, US-2)
- AC-2 While a finding is neither accepted nor dismissed, the "Turn into eval case" action shall be disabled and shall explain (tooltip or hint) "Accept or dismiss the finding first". (US-1, US-2)
- AC-3 When the user activates "Turn into eval case" on an accepted finding, the client shall open the case preview (Case Editor in "from finding" mode) pre-filled with: owner = the agent that produced the finding, name derived from the finding title (kebab-case, max 60 chars), the frozen input diff (AC-6), PR meta (title, body), and one expectation `must_find` with the finding's file, start line, end line, severity and category; nothing shall be stored until the user saves. (US-1)
- AC-4 When the user activates "Turn into eval case" on a dismissed finding, the client shall open the same preview pre-filled with one expectation `must_not_flag` (file, start line, end line of the finding), clearly labelled "Draft - confirm that this finding is a false positive". (US-2)
- AC-5 When the user saves a case created from a dismissed finding, the server shall store it with status `draft` unless the user chose "Confirm" in the preview, in which case it shall be stored as `active`; a draft case shall be listed in the Evals tab with a "Draft" label and a "Confirm" action that makes it `active`. (US-2)
- AC-6 When a case is created from a finding, the server shall freeze as the case input a unified diff built from the PR's stored changed files (`pr_files` patches) at that moment, plus the PR title and body; later commits, re-syncs or deletion of the PR shall not change the case. (US-1, US-2)
- AC-7 If the PR's full diff is larger than the case diff limit (NF-4), then the server shall freeze only the patch of the finding's file and the preview shall say "Diff reduced to <file> (PR diff too large)". (US-1, US-2)
- AC-8 The server shall store with each finding-based case its source reference: finding id, review id, PR id, PR number, repo `owner/name`, head commit SHA at creation, and the finding's original decision (`accepted` | `dismissed`). (US-1, US-2, US-6)
- AC-9 If a case already exists for a finding, then "Turn into eval case" shall open that existing case instead of creating a second one, and the server shall reject a second create for the same finding with a readable error. (US-1, US-2)
- AC-10 If the finding's file or line range is not inside the frozen diff (for example the PR got new commits after the review), then the preview shall show the reason and shall not allow saving until the user fixes the file / range or the diff (AC-17). (US-1, US-2)

### Case Editor (manual + edit)
- AC-11 The Evals tab shall offer "New eval case", which opens the Case Editor (design 06) with: Name (required), Input tabs Diff and PR meta (title, body), an Expectations list, Notes, Cancel, Save, and "Run case". (US-4)
- AC-12 The Case Editor shall let the user add, edit and remove expectations; each expectation shall have kind (`must_find` | `must_not_flag`), file (chosen from the files present in the diff), start line, end line, and optional severity, category and note. (US-4, US-3)
- AC-13 The Case Editor shall offer a read-only JSON view of the expected output in the shared contract shape, with a valid / invalid indicator (design 06 "valid JSON"); where the user edits the JSON directly, the editor shall validate it against the contract before Save. (resolved: default confirmed by the user, see Open questions) (US-4)
- AC-14 The Case Editor shall offer a "strict" switch: "No other findings expected". (US-4) (see AC-34)
- AC-15 When the user opens an existing case from the Evals tab, the Case Editor shall show its stored name, diff, PR meta, expectations, notes, status and source reference (link to the PR and finding when finding-based), and the result of the latest run that included it. (US-3, US-6)
- AC-16 When a case is saved, the server shall validate it and reject it with HTTP 422 and a readable message if: the name is empty or not unique within the owner; the diff cannot be parsed or contains no file; an expectation's file is not in the diff; an expectation's range has start > end or a line < 1; an expectation's range does not intersect any hunk of its file (new-side lines); a `must_find` and a `must_not_flag` of the same case overlap (same file, overlapping lines); the case has no expectation and is not strict. (US-3, US-4)
- AC-17 The Case Editor shall let the user replace the diff of any case (manual or finding-based) by pasting a unified diff; the source reference of a finding-based case shall be kept. (US-3, US-4)
- AC-18 When an ACTIVE case is created, edited or deleted, or a draft is confirmed (becomes active), the server shall increase that owner's dataset version by 1; creating, editing or deleting a draft does not change it (D2). (US-6, US-8)
- AC-19 When the user deletes a case (after a confirm dialog), the server shall remove it from future runs; existing runs shall keep their frozen copy and still show the case by its frozen name. (US-3, G2)
- AC-20 Where "Run on save" is on (design 06), when the user saves a valid active case, the client shall start a single-case run for it (AC-24). (US-4, US-5)

### Evals tab (agent editor)
- AC-21 The agent editor shall have an "Evals" tab (label from the existing `agents.json` key) next to Config, Skills and Context; it shall be reachable by URL so that a reload keeps the tab. (US-3)
- AC-22 The Evals tab shall show (design 05): metric cards for the latest full run (recall, precision, grounding "citation accuracy", cases passed `x/y`) with the change against the previous comparable run (same dataset version), the case list, "Run all evals", "New eval case", and a link "View full dashboard" to the agent's dashboard page. (US-3, US-6)
- AC-23 Each case row shall show the case name, a status icon (passed / failed / never run / draft), a one-line result of its latest run ("expected 1 finding, got 0", "expected 0 findings, got 0"), a label with the first expectation's severity and category (or "empty []" for a strict case with no `must_find`), and actions Run, Edit, Delete. (US-3, US-6)

### Runs
- AC-24 When `POST /agents/:id/eval-runs` is called (body: optional list of case ids, optional `trials`), the server shall create one eval run for that agent in status `queued`, return it at once, and execute it in the background; with no case ids it shall use every `active` case of the agent (a "full" run), with case ids a "subset" run. Draft cases shall never be executed. (US-5)
- AC-25 When an eval run is created, the server shall freeze into the run, before any model call: the full content of every case in scope (name, diff, PR meta, expectations, strict flag), the owner's dataset version, and the agent config of that moment - agent version number, provider, model, system prompt, strategy, and every linked enabled skill with its id, name, version number and body. (US-5, G2)
- AC-26 While a run is queued or running, edits, confirms and deletions of cases and changes of the agent or its skills shall not change that run's inputs or its results. (G2, US-11)
- AC-27 The server shall execute each case with the reviewer-core review pipeline using only the run's frozen inputs: the frozen system prompt, model, provider, strategy, frozen skill bodies, the case diff, and the case PR title/body as PR description; it shall not use repo-intel enrichment, Project Context documents or Intent. (resolved: default confirmed by the user, see Open questions) (US-5, G2)
- AC-28 Executions of an eval run shall not create or change `reviews`, `findings`, `agent_runs` or PR data, and shall not change agent statistics (accept rate, run counts). (G2)
- AC-29 Where `trials` is given (integer 1..5, default 1), the server shall execute every case that many times within the run and store each trial's result. (US-5, US-8)
- AC-30 The run status shall be one of `queued`, `running`, `done`, `partial` (at least one execution errored, at least one succeeded), `failed` (all executions errored or the run could not start), and the client shall refresh the status of a running run at least every 3 s until it ends. (US-5, US-9)
- AC-31 If an execution of a case fails (provider error, timeout NF-5, invalid model output after repairs), then the server shall store that execution with `error` and its message, count all of its `must_find` expectations as missed, give it no precision effect, mark the case failed, and continue with the next case. (US-5, US-6)
- AC-32 If the agent's provider has no API key, or the agent has no active case, then `POST /agents/:id/eval-runs` shall fail with a readable error (naming Settings for the key) without creating a run and without a model call. (US-5)
- AC-33 If an eval run for the same owner is already queued or running, then a new run request for that owner shall be rejected with HTTP 409 and the id of the active run. (US-5)
- AC-33a When the server starts, it shall mark every eval run still `queued` or `running` as `failed` with the error "interrupted (server restart)". (US-5)

### Scoring (pure code)
- AC-34 The scoring shall be a pure function of (frozen case expectations, strict flag, the findings kept by the grounding gate, the grounding kept/dropped counts) and shall make no model call, no network call and no database call. (G3, US-11)
- AC-35 A finding shall match an expectation when the file paths are equal after removing a leading `./` or `/`, and the inclusive line ranges overlap (`f.start <= e.end` and `e.start <= f.end`, after ordering each range so start <= end). Severity, category and title shall not affect matching. (G3)
- AC-36 For one execution: a `must_find` expectation is "found" when at least one finding matches it; a finding is a true positive (TP) when it matches at least one `must_find`; a finding is a false positive (FP) when it matches no `must_find` and either matches a `must_not_flag`, or the case is strict; any other finding is "unlabeled" and is neither TP nor FP. (G3)
- AC-37 Per execution: recall = found `must_find` / all `must_find` (null when the case has no `must_find`); precision = TP / (TP + FP) (null when TP + FP = 0); grounding pass rate = kept / (kept + dropped) from the citation-grounding gate (null when the agent returned no finding); invalid citations = dropped. (resolved: default confirmed by the user, see Open questions) (G3, US-6)
- AC-38 An execution shall pass when every `must_find` is found, no finding matches a `must_not_flag`, (if strict) there is no unlabeled finding, and it did not error. A case shall pass in a run when all its trials pass. (G3, US-6) (resolved: default confirmed by the user, see Open questions)
- AC-39 Run metrics shall be micro-averaged over all executions (all cases x trials): recall = sum found / sum `must_find`; precision = sum TP / sum (TP + FP); grounding pass rate = sum kept / sum (kept + dropped); invalid citations = sum dropped; cases passed = number of passing cases / cases in the run; a metric with a zero denominator shall be stored as null and shown as "-". (G3, US-6)
- AC-40 The server shall store per run: status, start and end time, full/subset, trials, dataset version, number of cases, the frozen config (AC-25), recall, precision, grounding pass rate, invalid citations, citations total, TP / FP / missed / unlabeled counts, cases passed, total cost in USD (sum of the pipeline's reported `costUsd`; null if any execution's cost is unknown), duration, and error. (US-6)
- AC-41 The server shall store per execution (case x trial): the case id and frozen case name, trial number, the kept findings (file, start line, end line, severity, category, title), the dropped (invalid-citation) count, which expectation each finding matched, recall, precision, grounding pass rate, pass, cost, duration, and error. (US-6)

### Run detail, history, compare, promote
- AC-42 The run history of an agent (Evals tab and agent dashboard page) shall list runs newest first with: ran at, prompt version (`v<agent version>`), model, dataset version, full/subset, status, recall, precision, grounding (citation), cases passed `x/y`, cost (design 03 table). (US-6, US-7)
- AC-43 When the user opens a run, the client shall show its metrics, invalid citations count, model, prompt version, dataset version, trials, cost, duration and a per-case table (name, pass/fail/error, expected vs got, recall, precision, invalid citations, matched expectations). (US-6)
- AC-44 The run history shall let the user select at most two runs; "Compare" shall be enabled only when exactly two runs are selected. (US-7)
- AC-45 When the user compares two runs, the client shall show (design 04): old -> new value and delta for recall, precision, grounding and cost, ordered older -> newer by start time; the per-case changes (pass -> fail, fail -> pass, added / removed cases); the differences in model, strategy and skill versions; and a line diff of the two runs' frozen system prompts with removed and added lines marked by both colour and a +/- sign. (US-7)
- AC-46 If the two compared runs have different dataset versions or different case sets, then the compare view shall show the warning "These runs used different case sets - deltas are not a fair comparison" above the deltas. (US-7, US-8)
- AC-47 The compare view shall show "Promote v<N>" for the newer run's config (and allow choosing the older one); when the user confirms, the server shall make that run's frozen agent config (provider, model, system prompt, strategy) the agent's current config, recorded as a new agent version (current + 1) in `agent_versions`, and the client shall refresh the agent. (resolved: default confirmed by the user, see Open questions) (US-7)
- AC-48 If the run's frozen config equals the agent's current config, then "Promote" shall be disabled with the hint "Already current". (US-7)

### Trend chart
- AC-49 The agent dashboard page shall show a "Metric trend" chart with one point per finished full run (status `done` or `partial`) in the chosen time range (7 / 30 / 90 days / all; default 30 days) and three series: recall, precision, grounding. (US-8)
- AC-50 When the user hovers or focuses a point, the chart shall show a tooltip with: ran at, model, prompt version, dataset version, cost, trials and the three values. (US-8)
- AC-51 If the points in the chart do not all share the same dataset version, then the chart shall not draw a connecting line between points of different dataset versions, shall mark the boundary, and shall show a visible warning "Points use different case sets (dataset v<a>, v<b>)". (US-8)
- AC-52 Where the latest full run's recall, precision or grounding is at least 0.02 lower than the previous full run with the same dataset version, the agent dashboard page and the Evals tab shall show an alert naming the metric, the drop in points and the prompt version (design 03 banner). (US-8)
- AC-53 The chart shall have a text alternative: a table (or visually hidden list) with the same values per point. (US-8, NF-7)

### Eval Dashboard (sidebar)
- AC-54 The sidebar shall have an "Eval Dashboard" item in the SKILLS LAB group that opens the Eval Dashboard page. (US-9)
- AC-55 The Eval Dashboard shall list every agent of the workspace with: name, model, last full run's prompt version, date, cases passed `x/y`, a small recall trend line, and latest recall / precision / grounding; an agent without runs shall show "never run". Activating a row shall open that agent's dashboard page (design 03) with an agent picker, time range, "Run eval", metric cards, trend, history. (US-9)
- AC-56 The Eval Dashboard shall list the 20 most recent eval runs of all agents (agent, ran at, prompt version, recall, precision, grounding, cases passed, status), including `queued`, `running`, `partial` and `failed` runs with their status visible. (US-9)
- AC-57 When the user activates "Run all agents", the client shall start one full run for every enabled agent that has at least one active case and shall report the agents skipped (no active case, no API key, run already active). (US-9)
- AC-58 While the workspace has no eval case, the Eval Dashboard and the Evals tab shall show an empty state explaining how to create the first case (from a finding or by hand). (US-9, US-3)

### Skill evals
- AC-59 The skill editor shall have an "Evals" tab (design 07) with a "x / y passing" summary, the skill's case list (same row shape as AC-23), "Run all evals" / "Run on evals", and "New eval case" (Case Editor with owner = the skill). (US-10)
- AC-60 When a skill's eval run starts, the server shall execute the skill's cases through a host agent: the host agent's frozen config with ONLY this skill (its current version) as the skill section, and shall record the host agent id + version and the skill id + version in the run. (resolved: default confirmed by the user, see Open questions) (US-10)
- AC-61 For a skill run, the "prompt version" shown everywhere shall be the skill version (`skill v<N>`) and the compare view shall diff the two runs' frozen skill bodies; "Promote" for a skill run shall restore that skill version as the skill's current body (same meaning as the existing skill restore). (US-10, US-7)
- AC-62 Skill eval runs shall follow every run, scoring and snapshot criterion of agent runs (AC-24..AC-41), with the owner = the skill. (US-10)

### Contracts and data
- AC-63 Eval cases, eval runs and per-execution results shall be stored in Postgres in the workspace; the template `eval_runs` table (one row per case run, unused by code) shall be reshaped or complemented so that a run is one record and each execution (case x trial) is a separate result record; existing migration files shall not be edited. (G2, US-6)
- AC-64 New or extended eval contracts shall be added identically to both `@devdigest/shared` copies (server and client), additively, without changing the meaning of existing fields in `knowledge.ts` / `eval-ci.ts`. (US-11, NF-8)
- AC-65 Every eval case, run and result shall be scoped to the caller's workspace; a request for an id of another workspace shall answer 404. (G2)
- AC-66 When an agent or a skill is deleted, the server shall delete its eval cases, runs and results. (US-3)

### verify:l06 and demo
- AC-67 The server package shall have a `verify:l06` script that runs Vitest on the eval tests only and exits 0 with no model key, no network and no Docker (the integration test is skipped without Docker). (US-11)
- AC-68 `verify:l06` shall include tests that prove: (a) a `must_find` counts as found on same file + overlapping lines, and not on another file or non-overlapping lines; (b) a finding on a `must_not_flag` lowers precision; (c) unlabeled findings do not change precision unless the case is strict; (d) scoring makes no LLM call (the scorer runs with an LLM double that fails the test if called, or receives no LLM at all); (e) editing / deleting a case after a run started does not change that run's frozen cases or results; (f) the two contract copies are identical; (g) optionally, migrations for the eval tables apply and the eval routes answer (integration, skipped without Docker). (US-11)
- AC-69 The demo workspace shall contain at least 8 curated, active cases for one product agent (default: Security Reviewer), with at least 4 cases containing `must_find`, at least 2 cases containing `must_not_flag`, at least 1 strict "clean" case, and at least 3 cases created from real findings. (resolved: default confirmed by the user, see Open questions) (US-12)
- AC-70 When the sensitivity sequence is run on the same dataset version - (1) baseline prompt, (2) a changed prompt, (3) a deliberately bad prompt (for example "report only style nits, never security issues") - run (3) shall have recall at least 0.20 lower than run (1), and at least one metric of run (2) shall differ from run (1); the three runs shall be visible in history and comparable (AC-45). (US-12)

### Untrusted input guard
- AC-71 The server shall pass the case diff and PR title/body to the model through the same untrusted-data wrapping as a normal review (reviewer-core prompt assembly), never as instructions. (US-5)
- AC-72 The client shall render case diffs, PR meta, finding titles, system prompts and prompt diffs as plain text (no HTML, no links taken from that text). (US-3, US-7)
- AC-73 The server shall not write case diff contents or system prompts into logs; logs shall contain only ids, sizes, counts, metrics, model and cost. (US-5)

## Addendum after the plan review (2026-12-09, main session; behaviour the user already approved in scope)
- AC-17a When a finding-based case is saved, the server shall check that the PR head SHA and the finding decision still match the preview; if either changed, it shall reject the save with 409 "PR changed, regenerate the preview" and save nothing.
- AC-17b When the user edits the frozen diff before saving, the case shall store `source.edited = true` and the server shall re-run the AC-10 validation on the edited diff.

## Edge cases
- EC-1 Finding neither accepted nor dismissed -> AC-2
- EC-2 PR got new commits after the review; finding lines no longer in the current diff -> AC-10, AC-17
- EC-3 PR diff too large to freeze -> AC-7
- EC-4 Same finding turned into a case twice / double click -> AC-9
- EC-5 Finding accepted, case saved, finding later dismissed (or the other way) -> accepted: no handling (the case is frozen and independent; the source reference keeps the original decision, AC-8)
- EC-6 PR, review or finding deleted after the case was saved -> AC-6 (case keeps its frozen input; the source link shows "source no longer available")
- EC-7 Case edited, confirmed or deleted while a run is running -> AC-26, AC-19
- EC-8 Agent config or skills changed while a run is running -> AC-25, AC-26
- EC-9 Agent with zero active cases, or only drafts -> AC-32, AC-24
- EC-10 No API key for the agent's provider -> AC-32
- EC-11 Second run for the same owner while one is active / two tabs -> AC-33
- EC-12 Server restart mid-run -> AC-33a
- EC-13 Model timeout, provider error or invalid output on one case -> AC-31
- EC-14 All executions error -> AC-30 (`failed`)
- EC-15 Agent returns zero findings (grounding denominator 0) -> AC-37, AC-39 (null, shown "-")
- EC-16 Agent cites a line outside the diff hunks -> AC-37 (dropped by the grounding gate = invalid citation; not scored as TP/FP)
- EC-17 Two findings hit the same `must_find` (duplicates) -> AC-36 (both TP; recall counts the expectation once) - see limitation L4
- EC-18 One finding overlaps two `must_find` -> AC-36 (one TP, both expectations found) - see limitation L5
- EC-19 `must_find` and `must_not_flag` overlap in one case -> AC-16
- EC-20 Paths with leading `./` or `/` -> AC-35
- EC-21 Renamed file in the diff -> accepted: no handling (the new path is used; expectations must use the new path)
- EC-22 Pasted text is not a valid unified diff / has no files -> AC-16
- EC-23 Expectation range outside the hunks -> AC-16, AC-10
- EC-24 Compare two runs with different dataset versions / case sets -> AC-46
- EC-25 Trend points with different dataset versions -> AC-51
- EC-26 Promote a config that is already current -> AC-48
- EC-27 Promote while the agent was edited in another tab -> accepted: no handling (Promote writes a new version on top of whatever is current)
- EC-28 Agent or skill deleted -> AC-66
- EC-29 Skill with no linked agent -> AC-60
- EC-30 Cost unknown for a provider -> AC-40 (cost null, shown "-")
- EC-31 Prompt injection text inside a case diff or PR body -> AC-71, AC-72
- EC-32 Secrets inside a pasted / frozen diff (e.g. `sk_live_...` in design 06) -> AC-73 (never logged); stored locally in Postgres like PR patches - accepted
- EC-33 Run with too many executions (cases x trials) -> NF-3
- EC-34 Case name collision within an owner -> AC-16
- EC-35 Single-case (subset) runs mixed with full runs -> AC-24, AC-49 (trend and "previous comparable run" use full runs only), AC-42 (subset label)

## Scoring rule limitations (must be documented in the product docs as well)
- L1 Location, not meaning: a finding about a different problem on the same lines counts as "found". Recall measures "the agent pointed at the right place", not "the agent explained the right bug".
- L2 Wide ranges over-match: a finding that cites lines 1-200 overlaps almost every expectation in that file; one wide finding can be TP for several expectations.
- L3 Partial labels: findings that match no expectation are ignored (unless strict), so precision is "precision on labelled locations", not global precision. Good new findings and new false positives in unlabelled code are both invisible.
- L4 Duplicates are not punished: two findings on the same `must_find` are both TP.
- L5 One finding can satisfy several `must_find` expectations that are close together.
- L6 Severity and category are not scored: a critical bug reported as a suggestion still counts as found.
- L7 Line drift: expectations are tied to the frozen diff; a case is only valid for that diff. Re-freezing a diff needs the expectations to be checked again.
- L8 Grounding is a separate gate: findings dropped as invalid citations never reach scoring, so a model that cites wrong lines loses recall AND shows invalid citations.
- L9 Full-file finding kinds (`secret_leak`, `lethal_trifecta`, `phantom`, `hook`) pass grounding by file only, but scoring still needs overlapping lines.
- L10 Non-determinism: one trial per case is noisy; small deltas (1 case) may be noise. Trials (AC-29) reduce, not remove, that noise.
- L11 Small dataset: 8 cases is a minimum for the exercise, not a production dataset (homework).

## Inputs & provenance
| Input | Source | When missing / stale |
|---|---|---|
| Finding (file, start/end line, severity, category, title, accepted/dismissed) | `findings` row (via its `reviews` row -> PR) | neither decision -> AC-2; deleted later -> case unaffected (EC-6) |
| Owner agent of a finding-based case | `reviews.agent_id` of the finding's review | agent deleted -> no case can be created (404); existing cases removed with the agent (AC-66) |
| Case input diff (finding-based) | `pr_files` patches of the PR at creation time, assembled as a unified diff (same assembly as the review fallback `diffFromPrFiles`) | no files -> preview shows "No files for this PR yet - open the PR to load its files" and Save is disabled; too large -> AC-7 |
| Case input diff (manual) | pasted by the user in the Case Editor | invalid -> AC-16 |
| PR meta (title, body) | `pull_requests` row at creation (finding-based) or typed (manual) | empty -> allowed, sent without a PR description |
| Expectations, strict flag, notes | user, in the preview / Case Editor | none and not strict -> AC-16 |
| Dataset version | per-owner counter, increased by AC-18 | new owner -> 0 until the first case |
| Agent config snapshot | the agent's current row + `agent_versions` (version number) + linked enabled skills with their current `skill_versions` body | skill links changed without an agent version bump -> still frozen correctly because skills are frozen by their own versions (AC-25) |
| Model / provider for executions | the frozen agent config (agent runs) or the host agent's config (skill runs, AC-60) | no key -> AC-32 |
| Findings of an execution, kept/dropped counts, cost | reviewer-core `reviewPullRequest` outcome (`review.findings`, `dropped`, `costUsd`) | provider error -> AC-31; cost null -> AC-40 |
| Run history, trend, dashboard data | stored eval runs and results (no model) | none -> empty state AC-58 |

## Cross-module interactions

```mermaid
sequenceDiagram
  participant UI as Client (FindingCard / Evals tab / Case Editor / Dashboard)
  participant EV as Eval module (cases, runs, scoring)
  participant RV as Reviews data (findings, reviews, pr_files, pull_requests)
  participant AG as Agents + Skills (agents, agent_versions, agent_skills, skill_versions)
  participant RC as reviewer-core (reviewPullRequest + grounding gate)
  participant LLM as LLM provider (agent's model)
  participant DB as eval tables

  UI->>EV: create draft from finding (preview, no write)
  EV->>RV: finding + review + PR + pr_files patches
  EV-->>UI: pre-filled case (diff frozen in the draft payload)
  UI->>EV: save case (validated)
  EV->>DB: insert case, dataset_version += 1
  UI->>EV: POST /agents/:id/eval-runs {case_ids?, trials?}
  EV->>AG: current config + version + linked enabled skills (+ bodies, versions)
  EV->>DB: insert run (queued) with frozen cases + frozen config
  EV-->>UI: run (queued)
  loop each case x trial (background)
    EV->>RC: frozen prompt/model/strategy/skills + case diff + PR meta
    RC->>LLM: review call(s)
    LLM-->>RC: findings
    RC-->>EV: kept findings, dropped (invalid citations), costUsd
    EV->>EV: score (pure, no LLM)
    EV->>DB: insert execution result
  end
  EV->>DB: run metrics, status done/partial/failed
  UI->>EV: poll run / history / dashboard / compare
  UI->>EV: promote run config
  EV->>AG: update agent config -> new agent version
```

Contract shapes (field names and types; file placement is the planner's call; follow the vendor/shared rules in `AGENTS.md`; existing `EvalCase`, `EvalRun`, `EvalCaseInput`, `EvalRunRecord`, `EvalDashboard` keep their meaning):

- `EvalExpectationKind` = `'must_find' | 'must_not_flag'`
- `EvalExpectation` = `{ id: string; kind: EvalExpectationKind; file: string; start_line: int >= 1; end_line: int >= 1; severity: Severity | null; category: FindingCategory | null; note: string | null }`
- `EvalExpectedOutput` (the typed value of the case's `expected_output`) = `{ expectations: EvalExpectation[]; strict: boolean }`
- `EvalCaseStatus` = `'draft' | 'active'`
- `EvalCaseSource` = `{ kind: 'finding' | 'manual'; finding_id: string | null; review_id: string | null; pr_id: string | null; pr_number: int | null; repo: string | null; head_sha: string | null; decision: 'accepted' | 'dismissed' | null }`
- `EvalCaseDetail` = existing `EvalCase` + `{ status: EvalCaseStatus; source: EvalCaseSource; expected: EvalExpectedOutput; pr_meta: { title: string; body: string }; created_at: string; updated_at: string; last_result: EvalCaseLastResult | null }`
- `EvalCaseLastResult` = `{ run_id: string; ran_at: string; pass: boolean; expected_must_find: int; got_findings: int; error: string | null }`
- `EvalCaseDraft` (preview from a finding, not stored) = `EvalCaseDetail` without `id`, `created_at`, `updated_at`, `last_result`, + `{ warnings: string[] }`
- `EvalRunStatus` = `'queued' | 'running' | 'done' | 'partial' | 'failed'`
- `EvalFrozenConfig` = `{ agent_id: string; agent_version: int; provider: Provider; model: string; system_prompt: string; strategy: ReviewStrategy; skills: { skill_id: string; name: string; version: int; body: string }[]; skill_under_test: { skill_id: string; version: int } | null }`
- `EvalMetrics` = `{ recall: number | null; precision: number | null; grounding_pass_rate: number | null; invalid_citations: int; citations_total: int; tp: int; fp: int; missed: int; unlabeled: int; cases_passed: int; cases_total: int }`
- `EvalRunSummary` = `{ id: string; owner_kind: EvalOwnerKind; owner_id: string; owner_name: string; status: EvalRunStatus; scope: 'full' | 'subset'; trials: int 1..5; dataset_version: int; case_ids: string[]; prompt_version_label: string; model: string; provider: Provider; metrics: EvalMetrics; cost_usd: number | null; duration_ms: int | null; started_at: string; finished_at: string | null; error: string | null }`
- `EvalRunDetail` = `EvalRunSummary` + `{ config: EvalFrozenConfig; results: EvalExecutionResult[] }`
- `EvalExecutionResult` = `{ case_id: string; case_name: string; trial: int; findings: { file: string; start_line: int; end_line: int; severity: Severity; category: string; title: string; matched: string[] (expectation ids); label: 'tp' | 'fp' | 'unlabeled' }[]; expectations: { id: string; kind: EvalExpectationKind; hit: boolean }[]; dropped: int; recall: number | null; precision: number | null; grounding_pass_rate: number | null; pass: boolean; cost_usd: number | null; duration_ms: int; error: string | null }`
- `EvalRunCreateInput` = `{ case_ids?: string[]; trials?: int 1..5; host_agent_id?: string (skill runs only) }`
- `EvalCompare` = `{ base: EvalRunSummary; head: EvalRunSummary; same_case_set: boolean; deltas: { recall: number | null; precision: number | null; grounding_pass_rate: number | null; cost_usd: number | null }; case_changes: { case_id: string; case_name: string; base: 'pass' | 'fail' | 'error' | 'absent'; head: 'pass' | 'fail' | 'error' | 'absent' }[]; config_changes: { field: string; base: string; head: string }[]; prompt_base: string; prompt_head: string }`
- `EvalTrendPoint` (extended, additive) = existing fields + `{ run_id: string; model: string; prompt_version_label: string; dataset_version: int; trials: int; grounding_pass_rate: number | null }` (`citation_accuracy` keeps meaning = grounding pass rate)
- Routes: `POST /agents/:id/eval-runs` is fixed by the homework; all other paths (case CRUD for agents and skills, draft-from-finding, run detail, history, compare, promote, dashboard, skill runs) are the planner's call.

Cache / invalidation: the dataset version changes on every case write (AC-18); run records never change after `done` / `partial` / `failed`. Client: case writes refresh the owner's case list; run start and run end refresh the owner's history, dashboard and Evals tab metrics; Promote refreshes the agent (or skill).

## Non-functional
- NF-1 Scoring cost: 0 model calls, 0 network calls; scoring of 100 executions x 20 findings each completes in <= 50 ms on a local machine.
- NF-2 Model calls per run = sum over executions of the reviewer-core pipeline's calls (1 call per execution for `single-pass`; more for map-reduce, as in a normal review). No other model call is made by the eval feature.
- NF-3 Run size limit: cases x trials <= 100 executions per run; larger requests are rejected with 422 before any model call. At most 200 cases per owner.
- NF-4 Case diff limit: <= 200 000 characters per case (fits the 1 MB request body limit, `server/INSIGHTS.md` 2026-12-02); PR meta body <= 10 000 characters.
- NF-5 Execution timeout: 120 s per execution; executions run one at a time within a run (concurrency 1); at most 1 active run per owner (AC-33).
- NF-6 Latency (local, no model): Eval Dashboard data and run history p95 <= 500 ms with 500 runs in the workspace; run status refresh <= 3 s interval (AC-30).
- NF-7 Accessibility: WCAG 2.1 AA for the new UI - all actions keyboard-operable with visible focus and accessible names; pass/fail, deltas and prompt-diff lines are conveyed by text or sign, not colour alone; the trend chart has a text alternative (AC-53); modals (Case Editor, Compare, Promote confirm) close with Esc and return focus to the opener; run status changes are announced in a polite live region.
- NF-8 Contract sync: both `@devdigest/shared` copies stay identical (`server/test/vendor-shared-sync.test.ts` passes).
- NF-9 i18n: every user-visible label comes from `client/messages/en/eval.json` (reusing existing keys) or `agents.json` / `skills.json`; no hard-coded UI strings.
- NF-10 `pnpm verify:l06` finishes in <= 60 s on a local machine without Docker.

## Untrusted inputs
| Input | Reaches | Guard |
|---|---|---|
| Case diff (from PR patches or pasted) | model, UI | reviewer-core untrusted wrapping (AC-71); plain-text render (AC-72); never logged (AC-73); size cap NF-4 |
| PR title / body (frozen or typed) | model, UI | passed as PR description through the existing wrapper (AC-71); plain text (AC-72) |
| Finding title / file paths (model output stored earlier) | UI, case name | plain text; name normalised to kebab-case (AC-3) |
| Model findings in eval executions | scoring, UI | grounding gate first; scoring uses only file + lines (AC-35); plain text (AC-72) |
| System prompts and skill bodies in compare / prompt diff | UI | plain text, no HTML (AC-72); not logged (AC-73) |
| Expectations JSON pasted by the user | server | contract validation, 422 on error (AC-13, AC-16) |

## Decisions (defaults taken in this draft, confirm or change)
- D1 (AC-6) Finding-based case freezes the WHOLE PR diff from `pr_files` at creation, not only the finding's file, so precision and `must_not_flag` see realistic context; fallback to one file when too large (AC-7).
- D2 (AC-5) Dismissed -> draft by default; drafts are never executed and do not change the dataset version until confirmed.
- D3 (AC-25) Skills are frozen by body + version in the run, because linking/unlinking skills or editing a skill body does not create a new agent version today (`agent_versions` is written only on agent config change).
- D4 (AC-27) Eval executions use only frozen inputs (no repo-intel, Project Context, Intent).
- D5 (AC-36, AC-37) Precision ignores unlabeled findings unless the case is strict.
- D6 (AC-47) Promote = copy the run's config into the agent as a new version; skill links untouched.
- D7 (AC-49, AC-52) Trend and "previous comparable run" use full runs only; subset runs appear in history with a "subset" label.
- D8 (AC-31) An errored execution counts its `must_find` as missed (no hidden improvement on errors).
- D9 (AC-60) Skill runs go through a host agent with only the skill under test.

## Open questions
All 7 resolved 2026-12-09: the user confirmed every default below.
1. AC-13 - Is editing raw expected-output JSON required, or form + read-only JSON enough? (default: form + read-only JSON)
2. AC-27 - Eval executions skip repo-intel, Project Context and Intent even for agents that use them? (default: skip)
3. AC-37 - Unlabeled findings ignored by precision unless the case is strict? (default: yes)
4. AC-38 - With trials > 1, does a case pass only when all trials pass? (default: all)
5. AC-47 - Promote leaves skill links and skill bodies unchanged and only lists differences? (default: yes)
6. AC-60 - Host agent for skill runs: user-picked linked agent (default) vs a fixed neutral harness with a workspace feature model?
7. AC-69 - Curated cases created through the UI only, or also by an idempotent seed? (default: UI only + test fixture)

## Traceability
| User story | Acceptance criteria |
|---|---|
| US-1 | AC-1, AC-2, AC-3, AC-6, AC-7, AC-8, AC-9, AC-10 |
| US-2 | AC-1, AC-2, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10 |
| US-3 | AC-12, AC-15, AC-16, AC-17, AC-19, AC-21, AC-22, AC-23, AC-58, AC-66, AC-72 |
| US-4 | AC-11, AC-12, AC-13, AC-14, AC-16, AC-17, AC-20 |
| US-5 | AC-20, AC-24, AC-25, AC-27, AC-29, AC-30, AC-31, AC-32, AC-33, AC-33a, AC-71, AC-73 |
| US-6 | AC-8, AC-15, AC-18, AC-22, AC-23, AC-31, AC-37, AC-38, AC-39, AC-40, AC-41, AC-42, AC-43, AC-63 |
| US-7 | AC-42, AC-44, AC-45, AC-46, AC-47, AC-48, AC-61, AC-72 |
| US-8 | AC-18, AC-29, AC-46, AC-49, AC-50, AC-51, AC-52, AC-53 |
| US-9 | AC-30, AC-54, AC-55, AC-56, AC-57, AC-58 |
| US-10 | AC-59, AC-60, AC-61, AC-62 |
| US-11 | AC-26, AC-34, AC-64, AC-67, AC-68 |
| US-12 | AC-69, AC-70 |

| Goal | Acceptance criteria |
|---|---|
| G1 | AC-1..AC-17, AC-20 |
| G2 | AC-6, AC-19, AC-25, AC-26, AC-27, AC-28, AC-63, AC-65 |
| G3 | AC-34..AC-41 |
| G4 | AC-21..AC-23, AC-42..AC-62 |
| G5 | AC-67, AC-68 |

Homework mapping: user scenarios -> US-1..US-7; "Turn into eval case" -> AC-1..AC-10; `POST /agents/:id/eval-runs` + snapshot -> AC-24..AC-26; scoring by code + limitations -> AC-34..AC-39, L1..L11; Evals tab -> AC-21..AC-23, AC-42..AC-45; Eval Dashboard in sidebar -> AC-54..AC-57; sensitivity test -> AC-70; acceptance "8 cases" -> AC-69; "run stores dataset version, agent config, model" -> AC-25, AC-40; `verify:l06` -> AC-67, AC-68. Extras: Case Editor -> AC-11..AC-17; trends -> AC-49..AC-53; Compare + Promote (design 04) -> AC-45..AC-48; Skill evals (design 07) -> AC-59..AC-62. Process items (spec/plan first, compare screenshot, video, PR text) are outside this spec.

## Verification hints
- AC-1..AC-5: PR page, accepted finding -> button opens preview with `must_find`; dismissed -> "Draft" label; open finding -> button disabled (component tests on FindingCard + Case Editor).
- AC-6, AC-7, AC-8, AC-10: service test with a PR whose `pr_files` change after case creation -> case diff unchanged; oversized diff -> one file + warning; source reference fields present.
- AC-9: two create requests for one finding -> second rejected; UI opens the existing case.
- AC-16: route tests for each 422 reason (ValidationError is 422, `server/INSIGHTS.md`).
- AC-18, AC-19: create / edit / delete -> dataset version +1 each; old run still shows the deleted case's frozen name.
- AC-24..AC-26, AC-68(e): service test with mock LLM: start run, edit and delete a case and change the agent prompt before executions finish -> stored run config, cases and results match the start state.
- AC-27, AC-71: captured prompt of an execution contains the frozen system prompt and frozen skill bodies, the PR body inside the untrusted wrapper, and no repo map / callers / project docs / intent section.
- AC-28: after a run, `reviews`, `findings`, `agent_runs` row counts are unchanged.
- AC-30, AC-31, AC-33, AC-33a: mock LLM that fails on one case -> `partial`, that case's `must_find` missed; second POST -> 409; restart with a `running` row -> `failed` "interrupted".
- AC-32: no key -> readable error, no run row, LLM mock not called.
- AC-34..AC-39, AC-68(a)-(d): pure unit tests on the scorer with fixtures (same file overlap, other file, adjacent non-overlapping lines, `./` paths, `must_not_flag` hit, unlabeled + strict, zero findings -> null), and an LLM double that throws if called.
- AC-40, AC-41: run detail response contains all listed fields; cost null when one execution's cost is null.
- AC-42..AC-48: UI - history table columns; select 2 runs -> Compare; deltas, case changes, prompt diff with +/-; different dataset versions -> warning; Promote -> `GET /agents/:id/versions` shows a new version with the promoted prompt; current config -> Promote disabled.
- AC-49..AC-53: chart component tests with fixtures of mixed dataset versions -> broken line + warning; tooltip fields; hidden table present; alert when precision drops by >= 0.02.
- AC-54..AC-58: sidebar item visible; dashboard lists agents incl. "never run"; recent runs include a `running` row; "Run all agents" reports skipped agents.
- AC-59..AC-62: skill Evals tab; skill run record has host agent + skill version; compare shows skill body diff; Promote restores the skill version.
- AC-63, AC-64, AC-66: new migration generated (no edits to existing files); vendor sync test passes; deleting an agent removes its cases and runs.
- AC-65: ids from another workspace -> 404 (route tests).
- AC-67: `cd server && pnpm verify:l06` green with no `.env` keys and Docker stopped.
- AC-69, AC-70: demo notes list the 8 cases and the three sensitivity runs with their metrics; Compare screenshot of baseline vs bad prompt.
- AC-72, AC-73: a case body with `<b>` renders literally; server log of a run contains no diff text (grep for a marker string).
