# Plan verification: specs/2026-12-17-multi-agent-review/plan.md - PASS

Range `006fee1..HEAD`, HEAD `a87882a`, verified 2026-12-17.

- **Acceptance criteria:** 46 of 46 are `done`.
- **Tasks:** T1 to T16 are all `done`.
- **Checks:** the server typecheck and unit tests are green at HEAD (921 passed, run by me). The client result from my last pass still applies (508 passed), because since then only `client/INSIGHTS.md` changed in `client/`. The full integration suite is green: 17 files, 113 tests, 0 failed, 0 skipped **[IT]**.
- **What changed since the last report:** the one red integration test is fixed. The cause was in the test setup, not in the product code.

**Evidence labels**
- "passed" means I ran the test myself.
- **[IT]** means an integration test and **[DB]** a database query, both **run by the main session, log read by the verifier**. My read-only hook blocks Docker.

**Path prefixes**
- `S` = `server/src/modules`
- `MA` = `client/src/app/repos/[repoId]/multi-agent/_components`, `R` = `MA/MultiRunResults/_components`
- `PR` = `client/src/app/repos/[repoId]/pulls/[number]/_components`

## Traceability: acceptance criteria
| Item | Tasks | Status | Evidence (code, test, commit) |
|---|---|---|---|
| AC-1 picker | T9 | done | `PR/AgentPicker/AgentPicker.tsx:82-98`; `lists every agent incl. the disabled label` passed; `55872de`. See deviation 1 |
| AC-2 start (N) | T9 | done | `AgentPicker.tsx:110-118`; same test (0) and `posts the picked ids` (2) passed; `55872de`. Disabled while pending: code only |
| AC-3 send set | T4, T7, T9 | done | `client/src/lib/hooks/multi-agent.ts:14-25`; `start posts exactly {agent_ids}...` passed; [IT] `agent_ids starts one multi-run with linked runs`; `7988f29`, `55872de`, `5791259` |
| AC-4 Configure link | T9, T10 | done | `AgentPicker.tsx:54,119`; `configure link carries pr and agents`, `preselects PR and agents...` passed; `55872de`, `7aab1b2` |
| AC-5 merged PR | T9 | done | `AgentPicker.tsx:81`; `shows the merged warning and still allows the run` passed; `55872de` |
| AC-6 sidebar + Configure | T10, T14 | done | `client/src/vendor/ui/nav.ts:26`, `MA/ConfigureRun/ConfigureRun.tsx`; new `nav.test > has the Multi-Agent Review entry with a label` and `ConfigureRun.test` passed; `4518566`, `7aab1b2`, `8f6d1aa` |
| AC-7 estimate, last 10 | T5, T6, T10 | done | `S/multi-agent/helpers.ts:95-113`, `repository.ts:76-108`; `ignores non-done samples and uses at most 10` passed; [IT] `estimate uses the last 10 runs`; `7789487`, `0b50b1a`. Leaving out CI runs: code only |
| AC-8 no history | T5, T10 | done | `helpers.ts:128-131`; `no history -> partial, excluded` and the ConfigureRun test passed; `7789487`, `7aab1b2` |
| AC-9 unknown cost | T5, T10 | done | `helpers.ts:104-111`; `null cost -> unknown, partial` passed; UI test asserts a dash and no `$0`; `7789487`, `7aab1b2` |
| AC-10 total, waves | T3, T5, T10 | done | `helpers.ts:115-132`; `5 agents, limit 3 -> wave max sum` passed; `7789487`. The agent-count text is not asserted |
| AC-11 empty diff | T4, T10 | done | `ConfigureRun.tsx` (`emptyDiff`, `canStart`), `S/reviews/service.ts:165-167`; `warns on an empty diff and disables start` passed; [IT] `PR without pr_files -> 422 diff_not_loaded, nothing written`; `7aab1b2`, `5791259` |
| AC-12 go to results | T7, T10, T14 | done | `ConfigureRun.tsx` (`onStart`); `...navigates to the results after start` passed; `7aab1b2` |
| AC-13 one multi-run, links | T2, T4 | done | `service.ts:170-189` (one transaction), `server/src/db/schema/runs.ts:34`; [IT] `agent_ids starts one multi-run with linked runs` (1 row, 3 links), `single agent and all:true leave the link null`; `8b11693`, `5791259` |
| AC-14 additive body, id | T1, T4 | done | `S/reviews/routes.ts:32-46`, `service.ts:194`; `RunRequest accepts agentId, all and agent_ids` passed; same two [IT] tests; `f00172a`, `5791259` |
| AC-15 reads + status | T5, T6 | done | `S/multi-agent/service.ts:29-53`, `helpers.ts:11-20`; `queued/running/done/failed derivation` passed; [IT] `statuses done / failed / queued...`, `all failed -> failed`, `latest returns the newest...`; `7789487`, `0b50b1a` |
| AC-16 bad set -> 422 | T4 | done | `S/reviews/agent-selection.ts:6-14`, `service.ts:153-160`; `agent-selection.test` 5/5 passed; [IT] `rejects bad selections with 422 and writes nothing` (empty, 6 ids, foreign agent); `5791259` |
| AC-17 workspace scope | T4, T6 | done | `S/multi-agent/repository.ts:18-43`, `service.ts:44-48`; [IT] `other workspace -> 404` (run and findings); `0b50b1a` |
| AC-18 mode kept | T14 | done | `MA/MultiRunResults/helpers.ts:8-22`; `switches mode ... remembers it after remount` passed; `4518566` |
| AC-19 column header | T11 | done | `R/AgentColumns/_components/AgentColumn/AgentColumn.tsx`; `AgentColumns.test` passed; `2b164d5`. No test uses a real cost or duration |
| AC-20 live status | T2, T3, T5, T7, T11 | done | `S/reviews/run-executor.ts:129-143`, hook poll `multi-agent.ts:33`; `runs at most 3 agents at once...`, `updates status label queued -> running -> done`, `polls while running and stops when done` passed; `f0ddae8`, `7988f29`, `2b164d5` |
| AC-21 log, live/stored | T11 | done | `AgentColumn.tsx` (`live`, `log`); `finished run opens no stream and shows the trace log`, `running column opens exactly one stream` passed; `2b164d5`. Live lines are never asserted (mock returns none) |
| AC-22 View trace | T8, T11 | done | `client/src/components/run-trace-drawer/_components/TraceBody/TraceBody.tsx:99-122`; `lists dropped findings and kept/total text`, `shows the run cost...`, new `View trace opens the drawer with the findings of that run only` passed; `8482b3f`, `2b164d5`, `8f6d1aa` |
| AC-23 failure isolated | T3, T11 | done | Isolation `run-executor.ts:149-169`; error text now set in `S/reviews/repository/run.repo.ts:98,109`; `isolates a failing agent`, `shows error and trace link for failed column` passed; [IT] `a cancelled or interrupted run keeps a reason the column can show`; `f0ddae8`, `2b164d5`, `99f6b62` |
| AC-24 run deleted | T2, T5, T6, T11 | done | `helpers.ts:53-59`; `missing run -> run_deleted`, `deleted run has no trace link` passed; [IT] `deleted run -> run_deleted...`; `7789487`, `0b50b1a`, `2b164d5` |
| AC-25 stored data only | T6, T11, T14 | done | `AgentColumn.tsx` (`live`); `finished run opens no stream...` passed; `2b164d5` |
| AC-26 tabs + list | T12 | done | `R/AgentTabs/AgentTabs.tsx:25-45,54-92`; `shows one tab per agent...` passed; `c1374e9`. Selecting a second finding and filtering by run: code only |
| AC-27 detail fields | T12 | done | `R/AgentTabs/_components/FindingDetail/FindingDetail.tsx:18-30`; `shows detail, no suggested fix...` passed; `c1374e9`. Severity, category, rationale and a real suggestion: code only |
| AC-28 Accept/Dismiss | T7, T12 | done | `FindingDetail.tsx:32-48`; accept call and visible state passed; `c1374e9`. The server actions are unchanged in this range, and their integration test passes |
| AC-29 eval case | T8, T12 | done | `client/src/components/turn-into-eval-button/TurnIntoEvalButton.tsx:67-94`; disabled and enabled tests passed; `8482b3f`, `c1374e9` |
| AC-30 Learn | T12 | done | `FindingDetail.tsx:51-54`; `...keeps Learn inert` passed; `c1374e9` |
| AC-31 failed/empty tab | T12 | done | `AgentTabs.tsx:29-33`; `shows the error of a failed run...`, new `does not claim a clean result before the findings are loaded` passed; `c1374e9`, `8f6d1aa` |
| AC-32 grouping rule | T5, T6 | done | `S/multi-agent/grouping.ts:30-72,106-112`; overlap, chain, disjoint, similarity and determinism tests passed; `7789487`. `./` removal is tested only in `eval-scoring.test` |
| AC-33 originals kept | T5 | done | `grouping.ts:95-103`; `members deep-equal the input findings` passed; `7789487` |
| AC-34 verdict cells | T5, T13 | done | `grouping.ts:78-90`, `R/DisagreeBlock/DisagreeBlock.tsx:36-50`; `same agent duplicates -> count 2`, `shows the three kinds of cells` passed; `7789487`, `120188b` |
| AC-35 no result | T5, T13 | done | `grouping.ts:80-82`, `R/DisagreeBlock/helpers.ts:12-16`; `failed agent -> no_result, not did_not_flag`, `says failed only about a failed run` passed; `7789487`, `120188b` |
| AC-36 conflict | T5, T13 | done | `grouping.ts:91-94`; three conflict tests passed; `7789487` |
| AC-37 only conflicts | T13 | done | `DisagreeBlock.tsx:69,83-92`; `toggle hides non-conflicts, then shows the empty state` passed; `120188b` |
| AC-38 open group, < 2 | T13 | done | `DisagreeBlock.tsx:51-57,68`; `needs two finished agents`, `expanding shows member agents and titles` passed; `120188b`. Rationale text is not asserted |
| AC-39 attribution | T1, T5, T6 | done | `server/src/vendor/shared/contracts/multi-agent.ts:14-22`, `helpers.ts:69-83`; contract and sync tests passed; [IT] `one attribution per finding with six fields`; `f00172a`, `0b50b1a` |
| AC-40 deleted agent | T5, T6, T12 | done | `helpers.ts:47-52,79-80`; `deleted agent keeps its run...` and UI "deleted agent" tests passed; [IT] `...deleted agent -> null agent, finding text unchanged`; `7789487`, `0b50b1a` |
| AC-41 contract documented | T1, T15 | done | spec lines 180 and 184, contract comment `multi-agent.ts:10-13`; sync test passed; `f00172a` |
| AC-42 latest on return | T6, T7, T14 | done | `MA/MultiAgentHomeView/MultiAgentHomeView.tsx:25-39`, link in `ConfigureRun.tsx`; `shows the latest multi-run of the PR`, new `links the last multi-agent review of the chosen PR` passed; `4518566`, `8f6d1aa`. See deviation 3 |
| AC-43 no multi-run | T14 | done | `MultiAgentHomeView.tsx:40-50`; `shows Configure run when there is no multi-run` passed; `4518566` |
| AC-44 link from PR page | T9 | done | `AgentPicker.tsx:122-126`; `latest link only when present` passed; `55872de`. Links the latest multi-run only |
| AC-45 measurement | T16 | done | `measurement.md:16-43`; [DB] all 4 runs match on id, agent, model, tokens, cost, duration, findings and grounding; `fea7ada`, `45cd940`. See the SHA note below |
| AC-46 honest numbers | T16 | done | `measurement.md:30-69`; I recomputed all totals and ratios and they match (1.98x, 8.45x, 3.22x, 2.86x, 7.39x); factors and "one run per arm" are stated; `fea7ada` |

## Measurement check [DB]
- Run from `ran_at` to the last end: 5228.9 ms and 38658.6 ms, against 5230 and 38655 in the file. "Within 4 ms" is correct.
- The "16 earlier runs, 1.7 to 35.0 seconds" claim matches: 16 runs, 1691 to 34986 ms.
- The failed run `2dc0ab28...` matches: 0 tokens and a `tool_choice` error.
- **SHA note:** PR #3 has the stated head SHA now, but `agent_runs` does not store a SHA. "Same SHA in both arms" therefore rests on the document and on the arms starting 19 seconds apart.

## Traceability: tasks
| Task | Status | Commit and note |
|---|---|---|
| T1 | done | `f00172a` |
| T2 | done | `8b11693`; the SQL only adds columns, an FK and an index |
| T3 | done | `f0ddae8`, `d6baa92`, `99f6b62` |
| T4 | done | `5791259`, `caf8762`; [IT] `multi-agent-start.it.test.ts` 4/4 and `reviews.it.test.ts` 7/7 |
| T5 | done | `7789487` |
| T6 | done | `0b50b1a` |
| T7 | done | `7988f29` |
| T8 | done | `8482b3f` |
| T9 | done | `55872de`, `d6baa92` |
| T10 | done | `7aab1b2`, `83b23bd`, `d6baa92`, `8f6d1aa` |
| T11 | done | `2b164d5`, `00acf65`, `d6baa92`, `8f6d1aa` |
| T12 | done | `c1374e9`, `d6baa92`, `8f6d1aa` |
| T13 | done | `120188b`, `d6baa92` |
| T14 | done | `4518566`, `8f6d1aa`; the one-time browser check is not evidenced |
| T15 | done | No commit expected; boundary clean and all suites green |
| T16 | done | `fea7ada`, `45cd940` |

## Commands run
- `cd server && pnpm typecheck` -> ok
- `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` -> 83 files, 921 tests passed
- `cd client && pnpm typecheck && pnpm test` -> ok; 105 files, 508 tests passed
- [IT] all `.it.test` suites with the edits of `caf8762` -> 17 of 17 files, 113 tests passed
- [DB] four read-only queries on `devdigest_l07a` -> match the document

## The red test (resolved)
`reviews.it.test.ts > finding actions: accept, dismiss` failed in the earlier full run. That run had 112 passed and 1 failed.

- **My earlier explanation was wrong.** I named load as the likely cause. The test also failed when run alone (one of the two solo logs I read, again at about 10 s), so load does not explain it.
- **Actual cause:** the test app had no `secrets` override, so it used the real key store (`server/src/platform/container.ts:90`). The intent step then called GitHub and OpenRouter for real, and a slow reply could pass the 10-second wait. The code confirms the key store part. The network calls were traced by the main session; I did not see that trace.
- **Fix:** `caf8762` adds `secrets: new MockSecretsProvider()` to `reviews.it.test.ts` and `multi-agent-start.it.test.ts`. The mock returns no keys. No assertion was changed, removed or skipped, and no wait was made longer.
- **Result [IT]:** the previously red test passes. The first multi-agent start test fell from 6450 ms to 367 ms, which fits the removal of real network calls.
- **Repeat runs:** the main session reports 5 of 5 green runs of the two suites (11/11 each). I did not see those logs, so the PASS rests on the full run and the code.
- **Other suites:** no other integration test starts a review, so none needs this fix.

The full log was recorded about 30 seconds before the commit and has no commit line. The main session says it used the same test edits, and the timings support that.

## Implicit checks
- Boundaries: ok. No change under `agent-runner/`, `reviewer-core/`, `e2e/`, `mcp-server/`, the `ci` module or schema, or lock files. Among existing migration files only `_journal.json` changed.
- Routes: ok. All four reads validate input with zod and are registered (`S/index.ts`).
- Type escapes: no `as any`, `@ts-ignore` or `.only`. One `any[]` in `server/test/multi-agent-helpers.test.ts:20`. `describe.skip` is only the Docker gate.
- First-pass defects: both fixed and tested (`8f6d1aa`). The "no POST" assertion that could never fail was removed.
- Small leftover: in Columns mode, `MultiRunResults.tsx:91` still passes `[]` while findings are loading or after that request fails. A trace drawer opened then says "No findings for this run." Not blocking.

## Deviations from spec or plan
1. The picker button still reads "Run Review"; "Pick agents to run" is only the panel's `aria-label` (`AgentPicker.tsx:59,64`).
2. "Start new review" is a link, not a button (`MultiRunResults.tsx:63`).
3. AC-42: from the sidebar the user picks a PR and then clicks a link to the latest review; it does not open by itself. It opens directly only at `?pr=<id>`, which nothing in the app links to. I accept this because the sidebar has no PR to start from.
4. `useRunReview` was removed from `client/src/lib/hooks/reviews.ts`, and `client/src/lib/agent-selection.ts` was added. Neither is in a task's owned paths.
5. `markRunStarted` returns a boolean, and a run cancelled while queued is skipped. Not in the plan; tested and useful.
6. Estimate query keys keep selection order; the plan said sorted. Correct, because waves depend on order.
7. Wall-clock is the longest run, not multi-run end minus start as T16 says. The file now gives both and they agree within 4 ms.
8. Planned tests not written: 3 x 100 findings read time (T6, NF-2), and 404 mapping in the route unit test (T6, covered by [IT] instead).

## Gaps to close
None that block the merge. Optional follow-ups:
1. In Columns mode, a trace drawer opened while findings are loading, or after that request fails, still says "No findings for this run." (`MultiRunResults.tsx:91` passes `[]`).
2. The read time for 3 x 100 findings (NF-2, 500 ms) has no test.

## Gate: PASS
Every acceptance criterion and task is `done`, and every required check is green.

Not checked: browser behaviour and the NF-2 read time. Also, "same head SHA in both arms" rests on `measurement.md`, because `agent_runs` does not store a SHA.
