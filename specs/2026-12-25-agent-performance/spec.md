# Agent Performance dashboard

Status: approved
Source: L08 homework, optional task (docs/lab8/l08-hw.md). Date: 2026-12-25.

## Problem
Runs, costs and finding decisions are saved, but there is no screen that compares agents. The homework
assumes that the agent page already has a Stats tab. This repo does not have one, so this feature adds both,
fed by the same endpoint.

## Goals
- One global screen, Agent Performance, for all agents in a chosen period.
- A Stats tab on the agent page that shows the same numbers for one agent.

## Non-goals
- No model calls, no new tables, no reconciliation with provider billing.
- Runs of deleted agents (`agent_id` is null) are not counted: their name is gone.

## Rules (the same for both screens)
- A run counts when `from <= ran_at < to`, its agent exists, and its status is `done`, `failed` or `cancelled`.
  Queued and running runs do not count. CI runs count.
- Total cost = sum of `cost_usd` of counted runs. An unknown cost is unknown, never $0.
  Avg cost = total cost / runs with a known cost.
- Avg duration = mean `duration_ms` of counted runs that have one above 0 (a run that fails before the model call is saved with 0).
- Accept rate = accepted / (accepted + dismissed) for the findings of counted runs. No decision = no rate.
  The rate in the summary is pooled over all agents, not a mean of the agents' rates.
- Cost by model uses the model saved on the run, not the agent's current model.
- Most active agent = most runs; a tie goes to the later last run, then to the name.
- Small sample = fewer than 5 decided findings.

## Acceptance criteria
- AC-1 The sidebar section GLOBAL shall have an Agent Performance item that opens `/agent-performance`.
- AC-2 The dashboard shall offer 1 day (last 24 hours), 30 days (default) and a custom date range; both custom dates are inclusive in the user's time zone.
- AC-3 If `from` is not before `to`, then the API shall answer 422 and the UI shall say that the range is wrong and not send the request.
- AC-4 The dashboard shall show Total runs, Total cost, Avg accept rate and Most active agent.
- AC-5 The table shall show Agent, Runs, Avg cost, Avg duration, Accept rate, Last run and a View link that opens the Stats tab of that agent with the same period. It also shows the agent's model and a Findings column with the trend of the last runs (as in the course reference branch).
- AC-6 The dashboard shall show the cost split by agent and by model; each split shall add up to Total cost.
- AC-7 For the same agent and period, runs, cost, duration and accept rate shall be equal on the dashboard and in the Stats tab.
- AC-8 Every accept rate shall show its denominator, and every average cost shall show how many runs had a known cost.
- AC-9 When the table is sorted by accept rate, agents with a small sample shall come after the others in both directions, and they shall be marked as a small sample.
- AC-10 While data loads, the screens shall show a skeleton; when the request fails, they shall show an error with Retry. Neither shall show zeros or old numbers as if they were current.
- AC-11 When no agent has runs in the period, the dashboard shall show one empty state instead of the table. When only some agents have none, their rows shall say so and show no zeros for cost, duration or rate.
- AC-12 Loading, reloading, sorting and expanding a row shall not start a review or a model call.
- AC-13 The cost areas shall say that cost is DevDigest's estimate and is not matched with provider billing.
- AC-14 A run or finding of another workspace shall never be counted.
