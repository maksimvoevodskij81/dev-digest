# Workflow retro ledger

One line per pipeline run, appended by `/workflow-retro`. Numbers come from
`.claude/skills/workflow-retro/scripts/collect.mjs` (subagent transcripts, nested ones included).

| Date | Workflow / feature | Subagent runs | Max parallel | Output tokens | Cache read | Wall time | Top action |
|---|---|---|---|---|---|---|---|
| 2026-12-08 | L04 Blast Radius (planner → 7 implementers → 2 reviewers → doc-writer) | 11 | 3 | 178.9K | 9.5M | 42 min | planner made 78 Bash calls (4.8M cache read, half the run): read files with Read/Grep, give it the verified facts up front |
| 2026-12-08 | L05 Project Context + PR Brief (2 specs, 2 plans + cross-model reviews, 31 tasks, 4 reviews) | 38 | 6 | 1.6M | 68.1M | 54 min | planners = 39% of cache read: one combined plan revision after cross-model review; try sonnet for the 2nd plan |
