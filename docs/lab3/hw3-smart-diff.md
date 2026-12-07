# HW3 - Smart Diff (requirements summary)

Source: GoIT LMS, AI Agentic Engineering 4, lesson 3 homework page (read 2026-12-02).
This is a paraphrased summary for planning; the GoIT page is authoritative.

## Goal
On the PR **Files changed** tab:
1. Group PR files by role, in fixed order **core -> tests -> wiring -> docs -> boilerplate**.
2. Show the latest review's findings inside the diff, so the reviewer reads code and findings in one place
   (the Agent runs tab stays as it is).

## Classification (pure function, first matching rule wins)
Order of checks (rule order is the decision, pin it in a test table "path -> role"):
1. **boilerplate**: `*.lock`, `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `dist/**`, `build/**`,
   `**/__snapshots__/**`, `*.snap`, `*.generated.*`, `*.min.js`
2. **tests**: `**/*.test.ts(x)`, `**/*.it.test.ts`, `**/*.spec.ts`, `**/test/**`, `**/tests/**`, `**/__tests__/**`, `e2e/**`
3. **wiring**: barrel `index.ts`/`index.js`, `*.config.*`, `tsconfig*.json`, `.eslintrc*`, `.env*`,
   `docker-compose*.yml`, `.github/**`, `.claude/**`
4. **docs**: `**/*.md`, `docs/**`, `README*`, `CHANGELOG*`, `LICENSE`
5. **core**: everything else

Required edge cases in the test table:
- `__tests__/__snapshots__/x.snap` -> boilerplate (snapshot rule is above tests)
- `.claude/skills/security/SKILL.md` -> wiring (`.claude/**` is above docs)
- `e2e/README.md` -> tests by this order (may be changed deliberately, but pinned in the test)

`classifyFile(path)` must be importable without HTTP (it will be reused as a prompt filter in L08).
Patterns + role order live in one constants file.

## Existing building blocks (reuse, do not rewrite)
- `GET /pulls/:id` -> `files[]` (`PrFile`: path, additions, deletions, patch|null).
- `GET /pulls/:id/reviews` -> reviews with `findings[]` (file, start_line, end_line, severity
  CRITICAL|WARNING|SUGGESTION, title, rationale, suggestion, confidence, accepted_at, dismissed_at). Anchor on `start_line`.
- Client hooks `client/src/lib/hooks/reviews.ts`: `usePrReviews(prId)`, `useFindingAction()` (cached).
- Contract `SmartDiff` in `*/src/vendor/shared/contracts/brief.ts` (both copies identical), `SmartDiffResponse` in `review-api.ts`.
  `SmartDiffRole` has only 3 values -> **the homework explicitly requires extending the enum to 5 in BOTH copies of brief.ts**
  (exception to the repo's "never edit existing vendor files" rule - the course requirement wins; copies must stay identical).
- UI: `DiffTab` -> `DiffViewer` (`client/src/components/diff-viewer/`); `FileCard` collapses, auto-expands up to
  `AUTO_EXPAND_MAX_LINES` (200), shows a comment counter; `parsePatch` (oldNo/newNo); `comments.ts` `keysForLine(ln)`
  (`RIGHT:<n>`/`LEFT:<n>`), `partitionThreads`; `CodeLine` renders threads under a line. Finding key: `RIGHT:${start_line}`.
- `FindingCard` (Agent runs tab, `_components/FindingCard/`); severity colours/labels: `SEV`, `SeverityBadge` in
  `client/src/vendor/ui/primitives/Badge.tsx`.
- i18n: `client/messages/en/prReview.json` key `smartDiff` (coreLabel, wiringLabel, boilerplateLabel, groupedByRole,
  filesCount, findingLines) -> add `testsLabel`, `docsLabel`.

## Suggested implementation
- Classifier in `server/src/modules/reviews/smart-diff/` (or a `smart-diff` module), constants file, test table first.
- Route `GET /pulls/:id/smart-diff`: PR files + latest review findings -> groups in fixed role order,
  `finding_lines` from `start_line`; `split_suggestion` minimal: `too_big: false`, `total_lines` = sum(additions+deletions), `proposed_splits: []`.
- Files changed tab: group header with role label + file count; docs & boilerplate collapsed by default; others by AUTO_EXPAND_MAX_LINES.
- Findings in diff: `usePrReviews(prId)` in DiffTab -> FileCard (next to commenting): group header counter, file-card dot, comment under the line.
- Build it with the lab pipeline: planner -> implementer -> (architecture-reviewer || plan-verifier).
  The PR description says which subagent did what and what plan-verifier found.

## Findings display
- Group header: dot + number before "N files" = number of FILES with findings (2 files with 5 findings -> 2).
- File card: dot next to the path, no number (different from the GitHub comment counter).
- Code line: comment with severity, title, rationale, Accept/Dismiss (looks like the Agent runs finding card);
  line has a coloured left bar + right label: CRITICAL -> blocker, WARNING -> warning, SUGGESTION -> suggestion.

## Acceptance criteria
**P1 (blocking, must be visible in the video)**
1. Files changed shows 5 groups core -> tests -> wiring -> docs -> boilerplate, each with role label and file count.
2. Lock file is boilerplate; docs and boilerplate are collapsed on open.
3. After Run review the group header shows the count of files with findings.
4. A file with findings shows the dot indicator.
5. In an expanded file the finding comment is under the right line: severity, title, rationale.
6. An "Original order" toggle restores the GitHub order.
7. Open PR with an implementation description and a 1-3 min demo video.

**P2 (mentor comments)**
- Patterns + role order in one constants file; classifier unit test table incl. the 3 edge cases.
- Route response validates against the `SmartDiff` contract; enum extended in both brief.ts copies.
- Viewing Smart Diff makes no new model call; grouping works before the first review.
- Finding line has the coloured bar + severity label.
- Accept / Dismiss in the comment work and change the finding state.
- A finding whose line is not in the patch is shown in a separate block at the end of the file.
- Finding comments can be hidden with the same toggle as GitHub comments.
- PR description lists the subagents used and what plan-verifier checked.

**P3 (nice to have)**
- Sticky group header; collapsible finding comment; empty state "review not run yet" instead of zero counters;
  counters update after Run review without reload; all labels from `prReview.json` `smartDiff`.

## Test PR (for the demo)
A PR in the fork, added to DevDigest as a repo, containing at least: one lock file (e.g. `pnpm-lock.yaml` from a new
dependency), one logic file in `server/src/` or `client/src/`, one test, one config or barrel file.
After Run review at least one finding must land in a **core** file (use a stronger model for the review agent).

## Video script ("Як перевірити")
1. Test PR -> Files changed -> 5 groups with labels and counts, docs/boilerplate collapsed.
2. Expand boilerplate -> lock file inside.
3. Run review -> back to Files changed -> group finding counter + file dot.
4. Expand a file with a finding -> comment under the line; toggle Original order and back.
5. One sentence: why grouping does not call the model.
