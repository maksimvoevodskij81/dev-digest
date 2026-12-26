# Verification: Mason cockpit, Part A (external findings)

Plan: `specs/2026-12-19-mason-cockpit/plan.md` (Part A). Range: `4caddca..HEAD` on `feat/external-findings`.
Part B ACs (AC-1..AC-30, AC-32, AC-35..AC-45, Mason half of AC-63) are out of scope for this plan.

## Verdict

PASS after one fix round. Plan-verifier first returned FAIL on AC-75 (finding card not keyboard-operable, two literal strings); fixed in 080766f. Architecture review first returned FAIL on one major (`category: 'external'` not in the contract); fixed in e5e4e25, scoped re-review PASS.

## Traceability (Part A, 36 ACs)

| ACs | Tasks | Status | Evidence |
|---|---|---|---|
| AC-31, AC-33, AC-60 | T8, T17 | done | `external-findings-reads.it.test.ts`; a9eb808, 2d4f7dd |
| AC-34, AC-61 | T9 | done | `eval-case-external.test.ts`; ddaec65 |
| AC-46 | T6, T7, T13, T19 | done | import route, poll, `useImportOnOpen` in `PrDetailHeader`, button; live poll 47 then 0 |
| AC-46a, AC-46b | T4, T7 | done | `external-findings-poll.it.test.ts`; 87709b9 |
| AC-47, AC-64, NF-8, NF-12 | T1, T2, T8 | done | contract test, sync test, migration 0020 (additive only) |
| AC-48, AC-49, AC-51, AC-52, AC-54, AC-55, AC-55a, AC-65, NF-11 | T3-T6 | done | helpers, github-review-comments, service tests |
| AC-50 | T2, T5 | done | advisory lock + partial unique indexes; repository IT |
| AC-53, AC-57 | T6 | done | service and IT tests (502 `EXTERNAL_IMPORT_UNAVAILABLE`, `GITHUB_TOKEN_WORK` config error) |
| AC-56, AC-58, NF-10 | T6, T8, T12, T19, T20 | done | static no-LLM/no-post test; score, smart-diff, MCP, DiffTab, brief filters |
| AC-59, AC-66 | T14, T17 | done | FindingCard, `safeCommentUrl` tests |
| AC-62, AC-67, AC-68, AC-72, AC-73 | T14, T18, T19 | done | SourceGroups, SourceGroup, SourceFilterBar tests |
| AC-63 (server half) | T6, T8 | done | import route; `source` / `external_id` in reads |
| AC-69, AC-70, AC-71, AC-74 | T9-T11, T13, T15-T17 | done | finding-links IT, skills-from-finding tests, button tests |
| AC-75 | T14-T19 + fix | done | keyboard header test in `FindingCard.test.tsx`; tab texts in messages (080766f) |

## Checks (final)

- server: typecheck, unit 1211/1211, integration 155/155 (Testcontainers via Colima)
- client: typecheck, 645/645
- mcp-server: typecheck, 14/14
- Live: `POST /repos/:id/poll` on SkillsTown/skt-inspire-api (work token) imported 47 comments (copilot + human, 17 PRs); a second poll imported 0.

## Known minors (not fixed here)

- The legacy poll route still upserts PRs itself (`modules/polling/routes.ts`); this change added the import call there. Move both into a polling service in a later refactor.
- The open-time import's pending/error state is not shown in the Findings tab; its failure is visible through the import status row and the retry button.

---

# Verification: Mason cockpit, Part B1 (read-only board, ticket page, inbox)

Plan: `plan.md`, section "# Part B1". DevDigest range: `personal..feat/mason-board`. flow-engine: branch `feat/status-inbox-json` (34d7671, 6ef83ed), built in a worktree so the live Mason on `main` was not touched.

## Verdict

PASS. Architecture review PASS (one minor import path, fixed in 673aabf). Plan verifier: 25/25 B1 ACs and NF-1..NF-8 traced to task, test and commit; its two `cannot-verify` items were then checked by hand (below).

## Checks

- server: typecheck, unit 1322/1322, integration 161/161 (Testcontainers via Colima)
- client: typecheck, 681/681
- flow-engine: typecheck, 2302 passed (1 skipped, not new); text goldens for `status` and `inbox` written and passing before `cli.ts` was edited
- Live, read-only against `~/flow`:
  - old flow-engine (no `--json`): `GET /mason/board` -> 502 `MASON_BAD_OUTPUT` with the "update flow-engine" hint
  - new flow-engine: board lists TA-664 ($12.61) and TA-706 ($2.04), the same as the text `status`; 52 skipped (51 old-flow, 1 no state.json)
  - `/mason/tickets/TA-664`, `TA-706` -> 200; `NOPE-1` -> 404; `abc` -> 422; `/mason/inbox` -> 4 items
  - `FLOW_ENGINE=/nonexistent` -> 503 `MASON_NOT_INSTALLED` (details: cliPath only); `FLOW_HOME=/nonexistent` -> 503 `MASON_HOME_MISSING` (details: flowHome only)
  - NF-1: board 0.28-0.33 s, ticket 0.24-0.25 s, both cold and cached (limits 3 s and 1 s)
  - no file in `~/flow` newer than the start marker; no key or token strings in responses
  - the three pages render in the browser with live data

## Open

- The board lists all 52 skipped folders one per line (AC-45 as written). Proposed to the owner: collapse old-flow folders into one line, list only real problems. Waiting for the owner's answer.
- DevDigest needs flow-engine with `status --json` / `inbox --json`. Until `feat/status-inbox-json` is merged, run the API with `FLOW_ENGINE` pointing at a build that has it.
