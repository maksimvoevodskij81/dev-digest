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
