# client insights

Append-only. Each entry: date, what, evidence (file:line). Only what is not obvious from the code.

## What Works

## What Doesn't Work
- 2026-12-02 · typecheck + vitest stay green while `next dev` fails with "Can't resolve './knowledge.js'": vendor/shared contracts use ESM `./x.js` specifiers and only TYPE imports were erased before; the first VALUE import (a zod schema) needs webpack `resolve.extensionAlias` `.js → .ts` (added in next.config.mjs) — always open the page in a browser after adding a contract value import · evidence: client/next.config.mjs (webpack), client/src/vendor/shared/contracts/skills.ts:2
- 2026-12-02 · A card that renders `data` when present hid failed refetches: React Query keeps the old `data` when a refetch (or a mutation) errors, so check `isError` even with data and show a "showing last saved" alert · evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/IntentCard.tsx:50
- 2026-12-02 · Rendered markdown looked like plain text: Tailwind preflight resets h1–h4/ul/ol inside the `@devdigest/ui` `<Markdown>`; typography for `.dd-md` lives in app globals.css (primitive untouched) · evidence: client/src/app/globals.css (.dd-md)

## Codebase Patterns
- 2026-11-24 · Per-run data on the PR page (cost, tokens) comes from `usePrRuns(prId)`, already loaded by page.tsx; child components call the same hook (shared React Query key `["pr-runs", prId]`) or get props from page.tsx — no new request · evidence: client/src/app/repos/[repoId]/pulls/[number]/page.tsx:46 (usePrRuns)
- 2026-12-02 · Derived PR data that changes when reviews change goes UNDER the reviews key (`["reviews", prId, "smart-diff"]`): every existing `invalidateQueries({queryKey: ["reviews", prId]})` (finding accept, run done) then refreshes it by prefix, no new wiring · evidence: client/src/lib/hooks/smart-diff.ts:12 (useSmartDiff)
- 2026-11-22 · `SeverityBadge` from `@devdigest/ui` already takes a `count` prop and `SEV[level].c` gives the severity color; reuse them for any per-severity UI instead of a new badge · evidence: client/src/vendor/ui/primitives/Badge.tsx:52 (SeverityBadge)
- 2026-12-09 · Any test that renders `FindingCard` now needs the `eval` messages in its intl provider (the Turn into eval case button); without them next-intl logs MISSING_MESSAGE (noise, not a failure) · evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx (TurnIntoEvalButton)
- 2026-12-10 · A kit `Modal` (position fixed, zIndex 50) rendered inside a muted FindingCard (`opacity: 0.6`) shows translucent and UNDER the sticky PR header: opacity < 1 creates a stacking context that traps the fixed child. Render modals opened from inside cards/lists with `createPortal(..., document.body)` · evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/_components/TurnIntoEvalButton/TurnIntoEvalButton.tsx
- 2026-12-17 · The multi-run estimate query keeps agent ids in selection order in its key and URL; do not sort them, because the server sums waves of 3 in that order and the time changes · evidence: client/src/lib/hooks/multi-agent.ts (useRunEstimate)
- 2026-12-17 · Pass `undefined`, not `[]`, to a list view while its query loads: `data ?? []` made a finished agent tab say "found no problems" before the findings arrived · evidence: client/src/app/repos/[repoId]/multi-agent/_components/MultiRunResults/_components/AgentTabs/AgentTabs.tsx (AgentTabs)
- 2026-12-17 · React Query `staleTime` is 30 s for the whole app, so server-computed flags that depend on another entity (CI `out_of_date` after an agent edit) stay old when the tab reopens. Set `staleTime: 0` on that query and invalidate it from the mutation · evidence: client/src/lib/providers.tsx:28, client/src/lib/hooks/ci.ts:41

## Tool & Library Notes
- 2026-12-08 · `pnpm test -- <path>` does NOT filter in client (the whole suite runs); for one file use `pnpm exec vitest run <path>` · evidence: client/package.json (test script)
- 2026-12-02 · jsdom's `File` has no `arrayBuffer()`: component tests of file uploads must mock the byte-reading helper (e.g. `fileToBase64`) with `vi.mock("./helpers", async (orig) => ({...await orig(), fileToBase64: …}))`, keeping the real size checks · evidence: client/src/app/skills/_components/SkillsListView/_components/ImportSkillModal/ImportSkillModal.test.tsx
- 2026-12-02 · `@devdigest/ui` `Toggle` has no aria-label prop and the kit `Modal`/`Drawer` × is hard-coded "Close" and ignores Esc; wrap Toggle in a `<label>` with visually hidden i18n text · evidence: client/src/app/skills/_components/SkillsListView/_components/SkillCard/SkillCard.tsx (label + srOnly)
- 2026-12-02 · The UI kit has no `--success` CSS variable (it silently resolves to nothing); the green token is `var(--ok)` · evidence: client/src/vendor/ui/styles.css:34
- 2026-11-22 · `@testing-library/user-event` is not installed in client; component tests use `fireEvent` from `@testing-library/react` (adding user-event means a lockfile change via pnpm) · evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.test.tsx:2
- 2026-12-10 · The kit `Drawer` has zIndex 50, below a kit `Modal` overlay (60): a drawer opened from inside a modal renders under it; wrap it in its own portal layer with `position: relative; zIndex: 70` · evidence: client/src/app/evals/_components/EvalDashboardView/_components/RunAllModal/RunAllModal.tsx
- 2026-12-17 · `pnpm typecheck` can fail with errors in `.next/types/validator.ts` while `next dev` is running, because the dev server rewrites those files; run it again before chasing the errors · evidence: client/tsconfig.json:33
- 2026-12-17 · A literal `${{ ... }}` in a messages JSON file makes next-intl throw `INVALID_MESSAGE: MALFORMED_ARGUMENT` and show the raw key; typecheck and tests stay green unless a test renders that message. Reword the text without braces · evidence: client/messages/en/ci.json:127 (eventInRun)

## Decisions
- 2026-12-02 · Agent Skills tab uses `Toggle` (not the design's checkbox): the link saves immediately (switch semantics) and checklist crit 37 says "тоггл"; when the design and the mentor checklist disagree, the checklist wins · evidence: client/src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab/_components/SkillRow/SkillRow.tsx, docs/lab2/skills-spec.md §10 D3
- 2026-12-02 · Optimistic list edits that can fire in quick succession (drag, drag, toggle) share a `mutationKey` and only the last in-flight mutation writes or rolls back the cache (`qc.isMutating({mutationKey}) === 1`); otherwise an older response clobbers the newer order · evidence: client/src/lib/hooks/skills.ts (useSetAgentSkills), client/src/lib/hooks/skills.test.tsx
- 2026-11-24 · Run cost is shown only where the written L01 lab asks: PR list COST column, verdict banner, run trace drawer; a cost next to each run's time in RunHistory was built, then removed at the user's request (the video prompts are not the spec) · evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx (TraceBody)
- 2026-11-25 · supersedes: 2026-11-24 · The mentor's reference DOES show cost per run in the Timeline ("16640 tok · $0.038" under the time), so RunHistory rows show tokens + cost again; the lab video prompts were the real spec after all · evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/RunHistory/RunHistory.tsx (timeline.runCost)
- 2026-11-22 · Severity counter buttons are disabled at count 0 but stay enabled while active, so the user can still clear a filter after hide-low drops that level to 0 · evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx:74 (FindingsPanel)

## Recurring Errors & Fixes
- 2026-12-02 · `next dev` answers 500 "Jest worker encountered 2 child process exceptions, exceeding retry limit" for some routes while others work: the compile workers died (here under memory pressure while test suites ran in parallel) — not a code bug; kill the :3000 process and restart `pnpm dev` · evidence: client/next.config.mjs (dev server), session 2026-12-02
- 2026-12-09 · `ProjectContextView.test.tsx` fails ~1 in 3 FULL `pnpm test` runs (7 tests at once, ~46 ms) but passes 6/6 alone - a load/order flake, not a code bug; re-run before treating it as a regression · evidence: client/src/app/repos/[repoId]/project-context/_components/ProjectContextView/ProjectContextView.test.tsx:1
- 2026-12-10 · CORRECTION of the 2026-12-09 ProjectContextView entry: it was a real test bug, not a flake. The test mocks `lib/repo-context` under two specifiers (`@/lib/repo-context` and a relative path); vitest uses whichever resolves first, and the relative mock lacked `useRepoNotFound` -> "No useRepoNotFound export is defined on the mock". When one module is mocked under two paths, give both mocks the same exports. Read the first error line in CI before calling a test flaky · evidence: client/src/app/repos/[repoId]/project-context/_components/ProjectContextView/ProjectContextView.test.tsx:20

## Session Notes
- 2026-12-08 · L05 Project Context UI (page, picker, Context tabs, trace) + PR Brief card and Files changed deep link · appended 1 entry (vitest path filter); client 328/328
- 2026-12-08 · L04 HW BlastCard on Overview + useBlastRadius/useResyncBlast hooks · nothing new (follows existing hook/card patterns); client tests 234/234
- 2026-11-22 · L01 severity counters in FindingsPanel (counts + click-to-filter + clear) · appended 3 entries (ui badge reuse, no user-event, active-counter decision); client tests 42/42 pass
- 2026-11-24 · L01 Run Cost Badge (RunCostBadge in PR list, verdict banner, trace drawer) · appended 2 entries (shared runs cache, lab placement decision); client tests 56/56
- 2026-12-02 · L02 Skills Lab pages, agent Skills tab, trace token badge + pr-self-review fixes · appended 6 entries (extensionAlias, .dd-md typography, jsdom File, Toggle/Modal a11y gaps, Toggle decision, concurrent optimistic edits); client tests 135/135
- 2026-12-02 · HW2 Conventions page, cards, create-skill modal · appended 1 entry (Next dev worker crash = restart); client tests 171/171
- 2026-12-02 · L03 Intent card + Smart Diff DiffTab (groups, findings in diff, toggles) via subagents · appended 3 entries (stale data hides errors, reviews-prefix key, --ok token); client tests 217/217
- 2026-12-09 · L06 Eval Pipeline UI (cases panel, editor, compare, dashboards); ProjectContextView flake noted.
- 2026-12-10 · L06 fixes (Case Editor portal, sub-cent cost, ProjectContextView mock) + eval parity UI (callout, run dialog, Run all, batch panel, lift panel) · appended 3 entries (portal from muted card, ProjectContextView correction, Drawer under Modal)
- 2026-12-17 · L07 multi-agent review UI (picker, Configure run, columns, tabs, disagree block) via /run-plan multi · appended 3 entries (estimate order, undefined vs [], .next types race)
- 2026-12-17 · Export to CI UI (wizard, CI tab, CI Runs page, shared table and drawer) via /run-plan · appended 2 entries (braces in messages, staleTime); client 520/520

## Open Questions
