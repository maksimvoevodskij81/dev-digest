# Verification - Eval Pipeline (L06 homework)

Verifier: `plan-verifier` (sonnet), 2026-12-09, range `lab/l06-evals..HEAD`. Architecture review:
`architecture-reviewer` (sonnet) - **PASS**, 0 blocker, 0 major, 2 minors (kept, see below).

Verifier verdict: FAIL on 1 doc gap + T22 pending. Both closed by the main session:
1. Scoring-rule limitations were not in the product docs → added as S1-S11 to `server/README.md` (0058437);
   the operational list keeps L1-L11.
2. T22 (AC-69, AC-70) → done: `demo.md` (10 curated cases, sensitivity test, compare screenshot), video.
3. Checks the verifier could not run in its sandbox, run by the main session: `as any` / `@ts-ignore` / `.only` grep on
   new lines → none (the two `describe.skip` are the Docker self-skip of the ITs); both `eval-pipeline.ts` copies
   byte-identical (`cmp`).

| AC | Status | Evidence (summary; full matrix in the verifier report) |
|---|---|---|
| AC-1..AC-18, AC-17a/b | done | case-service, validation, FindingCard, CaseEditor, CasesPanel tests; IT double-confirm |
| AC-19..AC-33a | done | run-service, snapshot, routes tests; IT concurrent starts, case write vs run start, reaper; reaper seen live after a Mac restart |
| AC-34..AC-41 | done | `eval-scoring.test.ts` (micro-averaging, unequal denominators, no-LLM spies) |
| AC-42..AC-62 | done | query-service, compare/promote, trend chart, dashboards, skill Evals tab tests; IT promote |
| AC-63..AC-68 | done | migrations 0013-0015 (legacy kept), cascades, foreign ids (IT 14/14); `verify:l06` |
| AC-69 | done | 10 active curated cases, 6 must_find + 2 must_not_flag + 1 strict (`demo.md`) |
| AC-70 | done | bad prompt recall 0.92 → 0.08; targeted prompt precision 1.00 → 0.86/0.80 (`demo.md`) |
| AC-71..AC-73 | done | untrusted wrapping, literal rendering, redaction tests |

Commands (main session): server typecheck + unit 759/759; `pnpm verify:l06` 11 files / 161 tests (~2 s, no model,
no Docker); integration (Colima) 89/90 - the 1 failure is the pre-existing flaky `reviews.it.test.ts` map-reduce test;
eval ITs 14/14; client typecheck + 390/390 (the unchanged L05 `ProjectContextView.test.tsx` flakes ~1 in 3 full runs,
6/6 alone); reviewer-core 46/46.

Minors kept: `CaseForm.tsx` imports `ApiError` from `lib/api` for an `instanceof` 409 check (no fetch); the query
service imports the agents/skills services behind narrow ports. Cost card rounds a $0.0036 run to `0.00`.
