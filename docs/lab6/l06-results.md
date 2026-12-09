# L06 lab results (2026-12-09)

Local runs on the Claude Code subscription: model under test `claude-haiku-4-5`, judge `claude-sonnet-5`
(evals/src/config.ts defaults). Skill Creator runs used sonnet subagents.

## Step 1-2: Skill Creator, `unit-testing` with vs without the skill
See `.claude/skills/unit-testing/evals/README.md`: 100% vs 87% on 3 cases; the user case
`stale-review-clock` 5/5 vs 4/5. Only "a comment before every expect" separates the two.
18 of 24 checks moved to code (`grade.mjs`: vitest run + regex), 6 stay with a judge.

## Step 3: agent `test-writer`, series of 5 (`pnpm eval:delta no-agent v1 v2 v3`)

| Practice | no-agent | v1 | v2 | v3 |
|---|---|---|---|---|
| **case pass (threshold 0.75)** | 0% | 20% | 100% | 100% |
| vi.useFakeTimers + vi.setSystemTime | 0% | 100% | 100% | 100% |
| vi.useRealTimers in afterEach | 0% | 20% | 50% | 100% |
| isReviewStale not mocked | 100% | 100% | 100% | 100% |
| file starts with `// Covers:` | 0% | 0% | 100% | 100% |

- **v1** = the agent before the change. **v2** = + Hard rule "every test file starts with a `// Covers:` block"
  (the lab's change): the practice moves 0% -> 100%, visible only in v2.
- **v3** = + the agent loads the `unit-testing` skill (frontmatter + a hard rule). The eval showed the agent
  restored real timers in only 20-50% of runs - that rule lives in the skill, not in the agent. With the skill: 100%.
- **no-agent** = `EVAL_CONFIG=baseline`, same tools, no agent text: plain haiku does not use fake timers at all.
- One v2 run crashed before writing a record (4 valid runs).

## Step 3 (system): workflow tier
- New case "a write-tests task is delegated to the test-writer" -> passes; the trace shows subagent `test-writer`.
- The course's 3 routing cases expected files that exist only in the course repo
  (`server/docs/api-contracts.md`, `reviewer-core/docs/pipeline.md`, `reviewer-core/insights/gotchas.md`).
  Adapted to our routing (`<pkg>/AGENTS.md` "Read when" -> `server/README.md`, `reviewer-core/README.md`,
  `reviewer-core/INSIGHTS.md`) -> 3/3 pass.

## Step 4: GitHub Actions (`.github/workflows/evals.yml`)

| PR | What changed | changes -> jobs | Result |
|---|---|---|---|
| #15 lab, run 1 | skill, 2 agents, workflow cases | skills(unit-testing), agents(test-writer, architecture-reviewer), workflow | skills ✓, test-writer ✓, **architecture-reviewer ✗**, workflow ✗ (report only) |
| #15 lab, run 2 | + adapted cases, reviewer fix | same | **all 5 jobs ✓** |
| #16 demo | 2 rules removed from `unit-testing` | **skills(unit-testing) only** | **skills ✗ -> PR blocked**; the failed practice is the removed rule (comment before every expect) |

- Run 1 found two real things: (a) the course's `architecture-reviewer` cases use another agent's rule names;
  adapted to our A1..A10 table; (b) **our reviewer had no rule for the mandatory `groundFindings()` gate** and
  mislabelled a server Fastify import as A5. Added rule `A10 core-grounding` and "name the rule exactly as its
  table row" -> local 2/4 -> 4/4, CI green.
- Only the changed artifacts run: #16 touched one skill, so agents and workflow did not run at all.

## Skill benchmark: `pnpm eval:benchmark skills/unit-testing -n 5` (haiku, with vs without the skill)

| Case | with skill | without |
|---|---|---|
| isReviewStale (user case) | 100% | 0% |
| session expiry | 80% | 0% |
| review summary (fake LLM) | 100% | 80% |
| fetch with retry | 80% | 0% |
| **mean** | **90%** | **20%** |

Per practice (5 runs each): with the skill, fake timers + `setSystemTime` 100% vs 0-60%; `useRealTimers` in
`afterEach` 100% vs 0-40%; fetch-only stub 80% vs 20%; a comment before every `expect` 60-100% vs 0%.
Non-discriminating (both 100%): 404 no-retry, no snapshots, fake LLM provider, no `vi.mock`, structure assertions.

Open: in the fetch case "a comment before every expect" fails **with** the skill too (0/5) - check whether the
judge is stricter than the skill there (e.g. `await expect(...).rejects` chains under one comment).
Note: the raw report also has architecture-reviewer rows - those runs overlapped with the benchmark and
share `results/records.jsonl`; run eval series one at a time.
