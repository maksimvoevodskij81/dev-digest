# Plan: Agent Performance dashboard

Spec: specs/2026-12-25-agent-performance/spec.md
Mode: multi. Parallel groups: T0 -> [T1, T2] -> live check.

## T0 Contract (main session)
Owned: `{server,client}/src/vendor/shared/contracts/productionize.ts`. Additive fields and `AgentPerfQuery`.
AC-3, AC-7, AC-8.

## T1 Server: GET /agents/performance
Owned: `server/src/modules/agent-performance/**`, `server/src/modules/index.ts` (register),
`server/test/agent-performance*.test.ts`.
- `GET /agents/performance?from&to&agent_id` returns `AgentPerf`. All agents of the workspace are in `agents`,
  also those with 0 runs. With `agent_id`: only that agent everywhere; unknown agent = 404.
- Repository: SQL only. Service: period default (last 30 days) and checks. Pure `helpers.ts`: rows to `AgentPerf`.
- Unit test for the helper, `*.it.test.ts` against real Postgres for the SQL.
AC-2, AC-3, AC-4, AC-6, AC-7, AC-8, AC-9 (data), AC-11 (data), AC-12, AC-14.

## T2 Client: dashboard page and Stats tab
Owned: `client/src/app/agent-performance/**`, `client/src/components/agent-performance/**`,
`client/src/lib/hooks/agent-performance.ts` (+ test), `client/src/vendor/ui/nav.ts` (+ test),
`client/messages/en/agentPerformance.json`, `client/messages/en/runs.json`,
`client/src/app/agents/[id]/_components/AgentEditor/**` (Stats tab, tab list), `client/src/app/agents/[id]/page.tsx`.
AC-1 to AC-13 (UI side).

## Live check (main session)
Dashboard on a copy of the dev database, compared with the Stats tab and with separate SQL.
`agent_runs` count before and after = no run was started.
