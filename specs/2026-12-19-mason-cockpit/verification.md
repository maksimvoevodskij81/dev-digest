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
