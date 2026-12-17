# Workflow retro ledger

One line per pipeline run, appended by `/workflow-retro`. Numbers come from
`.claude/skills/workflow-retro/scripts/collect.mjs` (subagent transcripts, nested ones included).

| Date | Workflow / feature | Subagent runs | Max parallel | Output tokens | Cache read | Wall time | Top action |
|---|---|---|---|---|---|---|---|
| 2026-12-08 | L04 Blast Radius (planner → 7 implementers → 2 reviewers → doc-writer) | 11 | 3 | 178.9K | 9.5M | 42 min | planner made 78 Bash calls (4.8M cache read, half the run): read files with Read/Grep, give it the verified facts up front |
| 2026-12-08 | L05 Project Context + PR Brief (2 specs, 2 plans + cross-model reviews, 31 tasks, 4 reviews) | 38 | 6 | 1.6M | 68.1M | 54 min | planners = 39% of cache read: one combined plan revision after cross-model review; try sonnet for the 2nd plan |
| 2026-12-17 | L07 A Multi-Agent Review (worktree devdigest-review, /run-plan multi, 14 implementers + arch review + verifier) | 16 | 4 | 491.8K (+303K main) | 25.0M (+56.4M main) | 29 min agents / 86 min session | verifier = 40% of cache read (9.8M, 94 Bash): hand it the test results instead of re-running; CI found a DB-before-validation bug that local tests hid (DB always up) |
| 2026-12-17 | L07 B Export to CI (worktree devdigest-ci, /run-plan multi, 13 implementers + arch review + verifier, then rebase on A + live GitHub Actions test) | 16 | 5 | 665.2K (+475K main) | 46.4M (+101.2M main) | 55 min agents / 2 h 35 min session | verifier 26.7M cache read, 214 Bash: cap verifier Bash; shared server mocks must not import adapter deps (reviewer-core CI broke on octokit) |
