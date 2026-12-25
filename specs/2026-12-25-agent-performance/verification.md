# Verification: Agent Performance dashboard - PASS

Range `origin/main..84d9203`. Checked by `plan-verifier` (read-only) and by a live run on a copy of the dev database.

| AC | Status | Evidence |
|---|---|---|
| AC-1 sidebar and page | done | `client/src/vendor/ui/nav.test.ts` |
| AC-2 period: 1 day, 30 days, custom | done | `components/agent-performance/helpers.test.ts` |
| AC-3 wrong range | done | API 422 (`agent-performance.it.test.ts`), no request in the UI (`agent-performance.test.tsx`) |
| AC-4 four tiles | done | `AgentPerformanceView.test.tsx`, `agent-performance-helpers.test.ts` |
| AC-5 table and View | done | `AgentPerformanceView.test.tsx`: tab and period are in the link |
| AC-6 cost splits | done | helpers test; live: by agent = by model = total |
| AC-7 same numbers in Stats | done | one hook and endpoint; the filtered row equals the dashboard row in the IT test and live |
| AC-8 denominators | done | `AgentPerformanceView.test.tsx` |
| AC-9 small sample | done | `helpers.test.ts`, both sort directions |
| AC-10 loading and error, no old numbers | done | view test; the hook test fails without `gcTime: 0` |
| AC-11 empty states | done | `AgentPerformanceView.test.tsx` |
| AC-12 no model call | done | one GET, SELECT only; live: `agent_runs` had 50 rows before and after |
| AC-13 cost note | done | tests of both screens |
| AC-14 other workspace | done | `agent-performance.it.test.ts` |

## Live check, 25 Nov - 26 Dec 2026

The endpoint against separately written SQL on the same copy:

| Agent | Runs | Not done | Priced | Cost | Avg duration | Findings |
|---|---|---|---|---|---|---|
| Security Reviewer | 14 | 4 | 10 | $1.1433 | 16.2 s | 15 |
| General Reviewer | 12 | 1 | 11 | $1.8934 | 35.9 s | 13 |
| DotNet Reviewer | 4 | 0 | 4 | $0.0976 | 7.3 s | 0 |
| Performance Reviewer | 4 | 0 | 4 | $0.0019 | 9.7 s | 4 |
| Total | 34 | 5 | 29 | $3.1362 | | 32 |

All values are equal. A reversed range answers 422, an unknown agent 404, a period without runs has null cost and rate.

## Tests

- client: 618 passed; server unit: 1141 passed; `agent-performance` with real Postgres: 11 passed; typecheck passes in both.
- Not covered by an automated test: a run with status `cancelled`, clicks on the period buttons (seen in the demo video).
- "1 day" and "30 days" move with the clock, so two screens opened minutes apart can differ by a new run. Compare with a custom period.
