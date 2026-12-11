# Verification - PR Brief

Verifier: `plan-verifier` (sonnet), 2026-12-08, range `1d7bbbb..HEAD`. Architecture review: `architecture-reviewer` (sonnet) - **PASS**, 2 minors (hooks barrel export - fixed in 9591413; large `page.tsx` - pre-existing, this PR made it thinner).

Verifier verdict: FAIL on 3 gaps, all closed afterwards by the main session:
1. Integration tests could not run in the verifier sandbox (no Docker). Main session: `pnpm exec vitest run .it.test --no-file-parallelism` with Colima -> **12 files, 76/76 passed**, incl. `brief.it.test.ts` (6: GET no call, POST one call + cached GET, stale after head change, cross-workspace 404, 422 no files, rate limit 10 -> 429 without a model call, other client 200) and `brief-repository.it.test.ts` (6). One older test (`reviews.it.test.ts` finding actions) failed once under load and passed alone (7/7) and on the full re-run - flaky, not related.
2. `demo.md` was missing - written: `specs/2026-12-08-pr-brief/demo.md` (live log lines with `calls: 1`, model before/after: deepseek-v4-flash attempts 2 -> gpt-4.1-mini attempts 1).
3. `.skip` / `.only` / `ts-ignore` / `as any` in new lines: `git diff 1d7bbbb..HEAD -U0` grep -> none.

| AC group | Tasks | Status | Evidence |
|---|---|---|---|
| AC-43 contracts (both copies) | T1 | done | `brief-contract.test.ts`, `vendor-shared-sync.test.ts` [7000188] |
| AC-1..4, 6..13, 16, 18, 44, 50 card UI | T12 | done | PrBriefCard / RiskList / ReviewFocusList tests [e223c91] |
| AC-5, 7, 19 overview layout, latest review | T13 | done | `usePrNavigation.test.tsx`, `latestReview.test.ts`, `OverviewTab.test.tsx` [3e91cda] |
| AC-14, 15, 17 deep link to file and line | T10, T13 | done | `FileCard.test.tsx`, `DiffTab.test.tsx`, `diff-path.test.ts` [a7473ab]; browser check in demo.md |
| AC-20, 23..25 client cache / regenerate | T11, T13 | done | `brief.test.tsx` [59627e0] |
| AC-20..22, 25, 26 server cache, GET no call, stale | T5, T8, T9 | done | `brief-service.test.ts` 20/20 [b7b5c10]; `brief.it.test.ts`, `brief-repository.it.test.ts` |
| AC-27, 27a, 32 one call, validation-only repair, budget per request | T15, T16, T8 | done | `llm-structured-policy.test.ts` [7e85bd9], reviewer-core 46/46 [5bd0316]; live `calls: 1` |
| AC-28, 29 log + facts only, no hunk bodies | T2, T3, T6, T8 | done | facts/prompt/helpers/service tests; live log in demo.md |
| AC-30..31, 33, 49 prompt budget, trim order, untrusted blocks | T3 | done | `brief-prompt.test.ts` [f7871a7] |
| AC-34, 34a, 35 specs from all enabled agents, unbudgeted | T7, T17 | done | `brief-specs.test.ts` [fa4e916], `project-context-resolve-budget.test.ts` [6f2198a] |
| AC-36..38 intent saved only, blast, linked issue by position, missing sources | T2, T8 | done | `brief-facts.test.ts` [5752d51] |
| AC-39..42 grounding: unknown paths dropped, lines snapped, caps, dropped counts | T4 | done | `brief-grounding.test.ts` [c650aaa] |
| AC-44..47 errors, config error, no files | T8, T9 | done | service tests, IT 422 |
| AC-48 rate limit | T9 | done | `brief.it.test.ts` rate-limit case |
| T14 demo | T14 | partial | `demo.md` (API + browser); the video is pending |

Commands (main session): server typecheck + unit 615/615; server integration 76/76; client typecheck + 328/328; reviewer-core typecheck + 46/46.
