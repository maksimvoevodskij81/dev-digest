## Plan verification: specs/2026-12-17-export-to-ci/plan.md

**Verdict for T1 to T14: PASS.** All 59 acceptance criteria in this scope are done. One non-functional item, NF-7 (accessibility), is still partial.
**T15 and T16: not started, not covered by this verdict.** AC-58 to AC-62 are not yet proven, so the feature has not been proven on real GitHub Actions.

Branch `feat/export-to-ci`, range `db43b78..8520f53`. Date 2026-12-17.

| Status | Count | AC |
|---|---|---|
| done | 59 | all in T1 to T14 |
| partial or missing | 0 | - |
| not yet proven (T15/T16) | 5 | AC-58, AC-59, AC-60, AC-61, AC-62 |

### After this verdict
Commit `429bdcf` fixes gap 2. The main session reproduced it in the browser: with focus inside the "Replace your edits?" dialog, one Esc closed the wizard and lost the edit. Now Esc closes only the dialog and the edit stays. Client checks after the fix: typecheck passes, 527 tests pass. The verifier has not reviewed this commit. It added lines to `ExportWizard.tsx` and `ExportWizard.test.tsx`, so later line numbers in those two files moved.

### After the rebase onto feature A (T16)
The branch was rebased onto `origin/main` (`db43b78`) after this report. Commit ids here are the new ones; the verifier checked the same changes before the rebase. The migration is now `0018_bored_pride.sql`, with the same SQL as before.

AC-58 is done. The main session ran all checks after the rebase: server unit 989, server integration 125, client 568 and agent-runner 36 tests pass, and typecheck and the runner build pass. Both migrations apply to a copy of the dev database. The browser menu shows Multi-Agent Review and CI Runs, and both pages open. The verifier has not repeated this. AC-59 to AC-62 were proven later on real GitHub Actions, see `demo.md`; the verifier has not repeated that either. The tables and counts in this report are from before the rebase.

### Path prefixes
All paths start at the repo root.
- `ci/` = `server/src/modules/ci/`
- `st/` = `server/test/`
- `ar/` = `agent-runner/src/`
- `AE/` = `client/src/app/agents/[id]/_components/AgentEditor/`
- `W/` = `AE/_components/CiTab/_components/ExportWizard/`
- `WT` = `W/ExportWizard.test.tsx`
- `RV/` = `client/src/app/ci-runs/_components/CiRunsView/`
- `RT/` = `client/src/components/ci-runs-table/`

I opened every cited test. Unit and client tests passed in my own run. "IT" tests passed in the coordinator's run; I checked each name in its log.

### Traceability: acceptance criteria
| AC | Tasks | Status | Evidence (code; test) | Commit |
|---|---|---|---|---|
| AC-1 | T13, T14 | done | `W/ExportWizard.tsx:81`; `WT:68`, `AE/_components/CiTab/CiTab.test.tsx:69` | 3e06f3b, 5c3bfcd |
| AC-2 | T6, T13 | done | `W/useExportWizard.ts:87-129`; `WT:78` (Back keeps repo and edit, no export call), `st/ci-export-service.test.ts:43` | 3e06f3b, 9da96c6 |
| AC-3 | T13 | done | `W/_components/TargetStep/TargetStep.tsx:24-34`; `WT:68`. It lists disabled linked skills too, but export skips them (`ci/export-service.ts:156`) | 3e06f3b |
| AC-4 | T13 | done | `W/constants.ts:12`; `WT:73` | 3e06f3b |
| AC-5 | T6, T8, T13 | done | `ci/export-service.ts:166`; `st/ci-routes.test.ts:59` (422), `WT:74-75` | 9da96c6, 23eac31, 3e06f3b |
| AC-6 | T4, T13 | done | `ci/bundle.ts:19-29`; `st/ci-bundle.test.ts:21`, `WT:78`. Workflow name is always `devdigest-<slug>.yml`, as the plan chose | f3af17f, 3e06f3b |
| AC-7 | T4, T6, T13 | done | `ci/bundle.ts:25`, `ci/export-service.ts:61`; `st/ci-bundle.test.ts:33`, `st/ci-export-service.test.ts:74`, `WT:163` | f3af17f, 9da96c6, 3e06f3b |
| AC-8 | T13 | done | `W/helpers.ts:37-39,42-87`, event text now matched on the raw line (`:75,83`). `W/helpers.test.ts:27-96` has a test for each rule of AC-29 to AC-33; `:76` covers ` #` in block and one-line `run`. `WT:108` (warning, Continue enabled), `WT:116` (readable text). Accepted limits are listed under the gaps | 3e06f3b, 9d4bdbf, 3c33b90, 8520f53 |
| AC-9 | T1, T13 | done | `ci-export.ts:18`; `st/ci-export-contract.test.ts:17,22`, `WT:123` | 6ff26c8, 3e06f3b |
| AC-10 | T1, T13 | done | `ci-export.ts:19`, `W/constants.ts:6-10`; `WT:135` selects `none`. The default is in code but not asserted directly | 6ff26c8, 3e06f3b |
| AC-11 | T13 | done | `W/useExportWizard.ts:62-79`; `WT:135` | 3e06f3b |
| AC-12 | T13 | done | `W/_components/InstallStep/InstallStep.tsx:24-33`; `WT:163,181` | 3e06f3b |
| AC-13 | T6 | done | `ci/export-service.ts:83-102,167`; `st/ci-export-service.test.ts:74,89`. Mock GitHub only | 9da96c6 |
| AC-14 | T6 | done | `ci/export-service.ts:91-93`; `st/ci-export-service.test.ts:95` | 9da96c6 |
| AC-15 | T4, T6, T13 | done | `ci/export-service.ts:72-76`; `st/ci-bundle.test.ts:47`, `st/ci-export-service.test.ts:124` (0 GitHub calls) | f3af17f, 9da96c6 |
| AC-16 | T6, T13 | done | `ci/export-service.ts:106-122`, `InstallStep.tsx:49-56`; IT `st/ci-export.it.test.ts:41,52`; `WT:181` | 9da96c6, 3e06f3b |
| AC-17 | T6, T13 | done | `InstallStep.tsx:52`; `WT:195-198` (name only, no input) | 3e06f3b |
| AC-18 | T6, T13 | done | `ci/export-service.ts:221-230`; `st/ci-export-service.test.ts:103,114`, `WT:163` | 9da96c6, 3e06f3b |
| AC-19 | T4, T6 | done | `ci/manifest.ts:41-61`; `st/ci-manifest.test.ts:59` (round trip) | f3af17f |
| AC-20 | T4, T6, T8 | done | `ci/manifest.ts:51-55`, before any write; `st/ci-manifest.test.ts:73`, `WT:219` | f3af17f, 9da96c6 |
| AC-21 | T4 | done | `ci/manifest.ts:42-50` copies 7 named fields; `st/ci-manifest.test.ts:84`. Weak test: its fixture has no secret to leak | f3af17f |
| AC-22 | T4 | done | `ci/workflow.ts:68,71`; `st/ci-workflow.test.ts:56,75` | f3af17f |
| AC-23 | T1, T3, T4 | done | `ci/workflow.ts:78`, `ar/index.ts:33`; `st/ci-workflow.test.ts:65`, `ar/run.test.ts:265,280,292` | f3af17f, 9c7d085 |
| AC-24 | T4 | done | `ci/workflow.ts:44`; `st/ci-workflow.test.ts:19` | f3af17f |
| AC-25 | T2, T6 | done | `ci/helpers.ts:14-17`; `st/ci-helpers.test.ts:12`, IT `st/ci-export.it.test.ts:41` (1, 1, 2) | 0938452, 9da96c6 |
| AC-26 | T3, T4 | done | `ci/workflow.ts:72-79`, `ar/context.ts:85,108-115`; `st/ci-workflow.test.ts:65`, `ar/context.test.ts:11` | f3af17f, 9c7d085 |
| AC-27 | T3 | done | `ar/run.ts:161,193`; `ar/run.test.ts:250,368` (exit 1) | 9c7d085 |
| AC-28 | T3 | done | `ar/run.test.ts:368` (CRITICAL gives 1), `:376` (WARNING gives 0). No SUGGESTION-only case | 9c7d085 |
| AC-28a | T14 | done | `AE/_components/CiTab/_components/FailOnSelect/FailOnSelect.tsx:13-21`; `CiTab.test.tsx:103` | 5c3bfcd |
| AC-28b | T13, T14 | done | `InstallStep.tsx:54-55`, `InstallationsList.tsx:40`, `CiTab.tsx:70`; `WT:196`, `CiTab.test.tsx:82-83`. Install shows it only after the export succeeds | 3e06f3b, 5c3bfcd |
| AC-29 | T4 | done | `ci/workflow.ts:36`; `st/ci-workflow.test.ts:37` | f3af17f |
| AC-30 | T4 | done | `ci/workflow.ts:43,63-64`; `st/ci-workflow.test.ts:27` | f3af17f |
| AC-31 | T4 | done | `ci/workflow.ts:73`; `st/ci-workflow.test.ts:59`, `ar/artifact.test.ts:45`. Real logs wait for AC-61 | f3af17f, 9c7d085 |
| AC-32 | T4 | done | `ci/constants.ts:25-29`; `st/ci-workflow.test.ts:43`. The coordinator compared the 3 SHAs with their tags through the GitHub API: all match. I did not repeat it | f3af17f |
| AC-33 | T4 | done | `ci/workflow.ts:71`; `st/ci-workflow.test.ts:51` | f3af17f |
| AC-34 | T4 | done | `ci/workflow.ts:56`; `st/ci-workflow.test.ts:23` (text only) | f3af17f |
| AC-35 | T3 | done | Title wrapped in `pr-title`: `ar/run.ts:149`; `ar/run.test.ts:215` asserts title, body and diff blocks plus the guard. The runner never fetches comments (`ar/github.ts`) | 9c7d085, 9d4bdbf |
| AC-36 | T4 | done | `ci/workflow.ts:49-51,58`; `st/ci-workflow.test.ts:22,24` | f3af17f |
| AC-37 | T5, T7 | done | No push route in `ci/routes.ts:30-68`; `st/ci-ingest-service.test.ts:38`, IT `st/ci-ingest.it.test.ts:62` | 36cf6ec, 2b7e518 |
| AC-38 | T1, T7, T8 | done | `ci/ingest-helpers.ts:53-58`; `st/ci-ingest-helpers.test.ts:46`, IT `st/ci-ingest.it.test.ts:70` (0 rows). The 422 is a code in `rejected[]`; the refresh call returns 200. Fits the pull channel | 6ff26c8, 2b7e518 |
| AC-39 | T5, T7 | done | `ci/ingest-helpers.ts:70-86`; `st/ci-ingest-helpers.test.ts:41,64`, IT `st/ci-ingest.it.test.ts:70` | 2b7e518 |
| AC-40 | T1, T3, T7 | done | `ar/artifact.ts:48-71`; `ar/artifact.test.ts:38,45`, `ar/run.test.ts:388` | 9c7d085 |
| AC-41 | T2, T7 | done | `ci/ingest-service.ts:142`, `ci/runs-repository.ts:124-169`. IT `st/ci-ingest.it.test.ts:80` (one row each, installation, agent, repo, PR, SHA, URL, model, duration, findings), `:106` (failed `ci_runs` insert leaves no agent run and no trace), `:121` (known PR linked). Model, duration and findings count are asserted on `ci_runs`, not on `agent_runs` | 0938452, 2b7e518, 3c33b90 |
| AC-42 | T2, T7 | done | Unique index `server/src/db/schema/ci.ts:73`, `ci/ingest-service.ts:91,98`; IT `st/ci-ingest.it.test.ts:80,97`. The race branch at `:98` has no test | 0938452, 2b7e518, 3c33b90 |
| AC-43 | T7 | done | `ci/ingest-helpers.ts:113-137`; `st/ci-ingest-helpers.test.ts:85`. `runner_version` is in code but not asserted | 2b7e518 |
| AC-44 | T7 | done | `ci/runs-repository.ts:129`; IT `st/ci-ingest.it.test.ts:91,93`: a counts-only artifact is stored with the installation's agent | 2b7e518, 3c33b90 |
| AC-45 | T2, T7 | done | `ci/ingest-service.ts:140,146`; IT `st/ci-ingest.it.test.ts:80-93`: repo, PR number, SHA and URL stored, `prId` null | 2b7e518, 3c33b90 |
| AC-46 | T8, T11, T12 | done | `client/src/vendor/ui/nav.ts:26`, `RT/CiRunsTable.tsx:23`; `RT/CiRunsTable.test.tsx:28,48` | c929712, 198abdd |
| AC-47 | T9, T12 | done | `RV/CiRunsView.tsx:59,80-93`; `RV/CiRunsView.test.tsx:57,63,70,95` | bdcf576, 198abdd |
| AC-48 | T11, T12 | done | `client/src/components/ci-run-drawer/CiRunDrawer.tsx:39-60`; `RV/CiRunsView.test.tsx:116`, `RT/CiRunsTable.test.tsx:48` | c929712, 198abdd, 5c3bfcd |
| AC-49 | T7, T11 | done | `RT/helpers.ts:4`; `RT/helpers.test.ts:5`, `RT/CiRunsTable.test.tsx:31`; IT `st/ci-ingest.it.test.ts:90` (null kept) | c929712, 2b7e518 |
| AC-50 | T8, T9, T12 | done | `ci/runs-repository.ts:177-178`; `RV/CiRunsView.test.tsx:79`, `client/src/lib/hooks/ci.test.tsx:65`. No test runs the SQL filter | bdcf576, 198abdd |
| AC-51 | T14 | done | `AE/constants.ts:16`, `CiTab.tsx:50-94`, `InstallationsList.tsx:37-52`; `CiTab.test.tsx:77,120`, `AE/helpers.test.ts:12`. Target and date columns not asserted | 5c3bfcd |
| AC-52 | T14 | done | `CiTab.tsx:50,73`; `CiTab.test.tsx:69` | 5c3bfcd |
| AC-53 | T6, T13, T14 | done | `ci/helpers.ts:20`; IT `st/ci-export.it.test.ts:66`, `CiTab.test.tsx:95`, `WT:211`. See risk 2 | 9da96c6, 5c3bfcd |
| AC-54 | T10, T12-T14 | done | No hard-coded UI text seen in the new components; `WT:116` reads a real warning text | 947f07d, 9d4bdbf, 3c33b90 |
| AC-55 | T2, T6, T8, T9 | done | `st/ci-routes.test.ts:46-81` (404, 422); IT `st/ci-ingest.it.test.ts:135`, `st/ci-export.it.test.ts:60` (other workspace). Preview, export and refresh are scoped in code (`ci/export-service.ts:148,164`, `ci/runs-repository.ts:85`) without their own cross-workspace test | 23eac31, 9da96c6 |
| AC-56 | T1, T16 | done | `st/vendor-shared-sync.test.ts`: 19 passed. Again after the rebase (AC-58) | 6ff26c8 |
| AC-57 | all | done | Typecheck and unit tests green in 3 packages at `3c33b90`. The runner sources did not change after the coordinator's build, so `agent-runner/dist/index.js` (14:20:46) is still current | all |
| AC-58 | T16 | not yet proven | Feature A not merged | - |
| AC-59 | T15 | not yet proven | Needs a real Actions run. See risk 1 | - |
| AC-60 | T15 | not yet proven | Gate logic unit-tested (AC-28) | - |
| AC-61 | T3, T15 | not yet proven | Unit part passes: `ar/artifact.test.ts:45`. Real logs not checked | 9c7d085 |
| AC-62 | T12, T15 | not yet proven | UI part tested (AC-46, AC-48) | 198abdd |

### Traceability: edge cases
| EC | Status | Evidence |
|---|---|---|
| EC-1 | done | `st/ci-manifest.test.ts:68` |
| EC-2 | done | `ci/bundle.ts:23`, `PreviewStep.tsx:49` |
| EC-3 | done | `st/ci-bundle.test.ts:34` |
| EC-4 | done | `st/ci-export-service.test.ts:95` |
| EC-5 | done | `st/ci-export-service.test.ts:103` (403) |
| EC-6 | done by code | `server/src/adapters/github/octokit.ts:289-299`; no test |
| EC-7 | done | As AC-34 |
| EC-8 | done | Delivered twice: IT `st/ci-ingest.it.test.ts:80`. Re-run: `:97` (attempt 2 gives a second row, then counts as a duplicate) |
| EC-9 | done | `st/ci-ingest-helpers.test.ts:64`, IT `st/ci-ingest.it.test.ts:70` |
| EC-10 | done | As AC-45 |
| EC-11 | done | `ar/run.test.ts:322` |
| EC-12 | done | `ar/run.test.ts:237`, `st/ci-ingest-helpers.test.ts:86` |
| EC-13 | done | `server/src/db/schema/ci.ts:49-53`; IT `st/ci-ingest.it.test.ts:144` (row kept, installation and agent null) |
| EC-14 | accepted by spec | No handling needed |
| EC-15 | done | `ar/run.test.ts:414`, `st/ci-export-service.test.ts:60` |
| EC-16 | done | `W/helpers.test.ts:37,41` (`pull_request_target` in 4 forms), `:53,57` (unpinned, no version comment), `WT:108` |
| EC-17 | done | Pull only, as AC-37 |

### Traceability: non-functional
| NF | Status | Evidence |
|---|---|---|
| NF-1 | done | No GitHub call: `st/ci-export-service.test.ts:43`. Time: coordinator's 10 requests with 10 enabled skills of about 8 KB, 0.007 to 0.023 s, limit 2 s. 15 files is the right count (10 skills + 5). I did not repeat it |
| NF-2, NF-3 | not yet proven | Timings belong to T15 |
| NF-4 | done | 50 per page: `st/ci-routes.test.ts:77`, `client/src/lib/hooks/ci.test.tsx:65`. Coordinator's 5 page opens: 219 to 250 ms from click to the 50th row, limit 1 s. That time includes the request, so it is stricter than the spec. I did not repeat it |
| NF-5 | done | `ci/constants.ts:33`; `st/ci-ingest-service.test.ts:50-63`, `st/ci-actions-adapter.test.ts:31`. A small zip that unpacks above 256 KB gets 422, not 413 (`ci/ingest-helpers.ts:35`) |
| NF-6 | done | `ci/constants.ts:34` (10 min) |
| NF-7 | **partial** | Keyboard part is good: `W/ExportWizard.tsx:32-51`, `WT:93`, plus the coordinator's Tab/Enter/Esc run. Still open for WCAG 2.1 AA: see gap 1 |
| NF-8 | not yet proven | Unit part passes (`st/ci-export-service.test.ts:110`, `st/ci-ingest-service.test.ts:88`); final check is AC-61 |

### Tasks
- T1 to T14: implemented and committed. NF-7, which T13 also covers, is partial.
- T15, T16: not started, by decision.

### Known deviations
| Deviation | Verdict |
|---|---|
| 512 KB body limit | OK. The contract allows 65,536 chars, about 393 KB escaped; `st/ci-routes.test.ts:90` proves it. NF-5 covers ingest only |
| Extra `runner/package.json` | OK. The bundle is ESM, and the file is shown in Preview |
| `DEVDIGEST_AGENT` slug | OK. Needed for EC-15; bad slugs are rejected (`ar/run.test.ts:432`) |
| Runner placeholder in responses | OK. Real bytes go to the commit and zip (`st/ci-export-service.test.ts:82,133`) |
| Same slug rejected | OK. Protects EC-15 |
| `db:migrate` not run on `devdigest` | OK for the spec. Run it before this branch uses that database. I did not check `devdigest_ci` |
| Runner is OpenRouter only | No AC is broken by its text, but it can fail AC-59. See risk 1 |

### Commands run
By me at `8520f53`:
- `cd client && pnpm typecheck && pnpm test` -> 103 files, 526 passed

By me at `3c33b90` (no server or runner file changed since):
- `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` -> 87 files, 950 passed
- `cd agent-runner && pnpm typecheck && pnpm test` -> 5 files, 36 passed

By the coordinator:
- Full `.it.test` suite with Docker and blank keys -> 17 files, 112 passed. I read the log.
- `cd agent-runner && pnpm build` at `9d4bdbf` -> `dist` rebuilt. I checked its time and content.
- For these I have only the reported results: 10 preview requests (NF-1), 5 page opens (NF-4), the SHA and tag comparison (AC-32), the lint warnings in the browser, and the keyboard run (NF-7).

In the first round I started the two `ci-*.it.test.ts` files without blanking the provider keys, against the instruction. The container never started, so no test body ran.

### Implicit checks
- Errors not swallowed: ok. Skipped runs are logged (`ci/ingest-service.ts:52,102`), but a skipped single run is not shown to the user.
- Routes validated and wired: ok (`ci/routes.ts`, `server/src/modules/index.ts:50`).
- Contract in both copies: ok.
- A-owned files, `eval-ci.ts`, `api.ts`, old migrations: not changed in the range.
- `as any`, `@ts-ignore`, `.skip`, `.only`: no hits in the files I read. The automated search was blocked.

### Gaps to close
1. **NF-7, visible focus on the select.** `client/src/vendor/ui/kit/SelectInput.tsx:39` sets `outline: "none"` inline, which overrides the global focus ring (`client/src/vendor/ui/styles.css:214`). I found no other focus style in the kit, so a keyboard user cannot see focus on the repository select. WCAG 2.4.7 (level AA) asks for it.
   - The "Fail CI on" select and the CI Runs filters use the same component.
   - `Textarea.tsx:34` has the same line, but its text cursor still shows where the focus is.
   - This is old shared kit code, not code from this branch, and `vendor/ui` edits need the owner's agreement.
   - The kit `Modal` dialog also has no accessible name (`client/src/vendor/ui/kit/Modal.tsx`).
2. **Esc in the "Replace your edits?" dialog, to check in the browser.** Both the dialog (`client/src/components/confirm-modal/ConfirmDeleteModal.tsx:37`) and the wizard (`W/ExportWizard.tsx:44-48`) listen for Esc. If focus is inside the dialog, one Esc might close the dialog and then the whole wizard, and the edits would be lost. I only read the code; I did not reproduce it, and no test covers it. To check: edit the workflow, change the post mode, Tab into the dialog, press Esc. The wizard must stay open.
3. **T15 and T16** for AC-58 to AC-62, NF-2, NF-3 and NF-8. The three risks from the previous report (provider, skill text edits, old `devdigest/ci` branch) still stand; decide them before T15.

**Accepted limits of the AC-8 lint.** These forms give no warning. They are rare, and the user still reviews the PR:
- a key inside an inline `env: { ... }` map
- a checkout done with `git` or `gh` inside a `run:` line
- a `run:` block with an indentation number, such as `|2`

### Risks to decide before T15
1. **Provider.** An `openai` or `anthropic` agent exports without a warning, but the runner always calls OpenRouter (`ar/index.ts:39`). The job can then be red. This is now noted in `server/INSIGHTS.md`, but the user of the wizard still sees nothing. Use an OpenRouter agent for the demo, or warn at export.
2. **Skill text edits are not "Out of date".** The hash covers skill names, not skill bodies (`ci/export-service.ts:157-158`). This meets the literal AC-53 text, but the exported skill file can be old with no sign in the UI.
3. **Old `devdigest/ci` branch.** If the branch is left after a merge, the next export commits on its old tip, not on the current base (`octokit.ts:278-285`). Delete the branch after each merge, or handle it.

### Not checked
- The running API (:3021) and web app (:3020) by me. The read-only guard blocked `curl` and `gh`.
- A WCAG audit: contrast, screen reader, and keyboard use of the CI tab and CI Runs page.
- Any real GitHub call from the product: opening a PR, an Actions run, a real artifact.
- Architecture quality, which is outside this check.
