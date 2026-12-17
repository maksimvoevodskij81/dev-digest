# Measurement: 1 agent vs 3 agents

Date: 2026-12-17. Covers AC-45 and AC-46. One run per arm, no repeats.

## Setup

| | |
|---|---|
| PR | `maksimvoevodskij81/dev-digest` #3, "feat(reviews): share a review to an external webhook", 1 file, +40 lines |
| Head SHA | `658e5f2afa5035cc5eb7bf546f5e76d381bdaa5c` in both arms |
| Model | `deepseek/deepseek-v4-flash` through OpenRouter for every agent |
| Agents | Security Reviewer (security), General Reviewer (stack: its prompt targets Node, Fastify and Drizzle), Conventions Reviewer (repo conventions, created for this measurement) |
| Database | `devdigest_l07a`, a copy of the local `devdigest` database. The run ids below exist only there |
| Started from | Arm 1: the picker on the PR page. Arm 3: Configure run |

## Runs

Every row is one `agent_runs` record.

| Arm | `agent_runs` id | Agent | Tokens in | Tokens out | Cost, USD | Duration, ms | Findings | Grounding |
|---|---|---|---|---|---|---|---|---|
| 1 agent | `5a96c16b-1e72-42a9-a941-edcf3f89230a` | Security Reviewer | 4204 | 1003 | 0.0005589 | 5230 | 4 | 4/4 passed |
| 3 agents | `936b21db-2fab-4d30-a22f-7fe71338f938` | Security Reviewer | 4204 | 943 | 0.000253188 | 4661 | 3 | 3/3 passed |
| 3 agents | `25e9564f-56c8-4788-b731-322edb422f2b` | General Reviewer | 2472 | 3943 | 0.00072506 | 38655 | 4 | 4/4 passed |
| 3 agents | `d8a58fb3-0203-47f6-bdca-62afd6acefee` | Conventions Reviewer | 1637 | 3592 | 0.00061747 | 31754 | 4 | 4/4 passed |

Multi-run ids: `92457c8e-0ad1-46ac-967b-c02bf214d6d9` (1 agent) and
`ab6cefc8-2359-4fd1-a763-c40de7f6a69f` (3 agents).

## Totals and ratios

| Metric | 1 agent | 3 agents | 3 vs 1 |
|---|---|---|---|
| Tokens in | 4204 | 8313 | 1.98x |
| Tokens out | 1003 | 8478 | 8.45x |
| Tokens, total | 5207 | 16791 | 3.22x |
| Cost, USD | 0.0005589 | 0.001595718 | 2.86x |
| Wall-clock, ms | 5230 | 38655 | 7.39x |

Wall-clock is the longest run of the arm. Counted from the multi-run start (`ran_at`) to the
end of the last run it is the same within 4 ms, because the diff came from the database. The three agents started at the same time
(`started_at` 12:49:09.542 for all of them), so the slowest one sets the end. The sum of
the three durations is 75070 ms.

## What moves these ratios

- Parallel execution, limit 3. Three agents fit in one wave, so the arm took 38.7 s and not
  the 75.1 s that the same runs would take one after another.
- Answer length. The General and Conventions reviewers wrote about 4 times more output
  tokens than the Security Reviewer. This explains most of the 8.45x in output tokens and
  probably most of the wall-clock difference.
- Prompt size. Each agent has its own prompt, skills and attached documents. The Security
  Reviewer has the longest input, so input tokens grew by less than 3x.
- Provider caching or routing. The two Security runs had the same input size and almost the same
  output, but the second one cost 45% of the first. It ran 19 seconds later. A cached prompt
  or a different upstream provider could cause this; the stored data does not show which.
- Shared preparation. The diff and the PR intent are loaded once per start, so three agents
  do not repeat that work. Its model cost, if any, is not part of `agent_runs`.

## Limits

One run per arm on one small PR cannot show the spread. The 16 earlier finished
runs of the General Reviewer on this model took from 1.7 to 35.0 seconds, so the wall-clock ratio can change a lot
from run to run. The findings count says how much the agents reported and that the cited
lines exist in the diff. It does not say that the findings are correct.

One earlier start with the Security Reviewer on `claude-sonnet-5-5` failed before any tokens
were used (`agent_runs` id `2dc0ab28-c41c-4eac-b2ac-975e59847970`): the API rejects the forced
`tool_choice` that the Anthropic adapter on this branch sends. It is not part of either arm.
