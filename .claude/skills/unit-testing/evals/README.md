# unit-testing - Skill Creator evals

Case folders in the `claude plugin eval` layout (`prompt.md`, `case.yaml`, `graders/`, `files/`, `place-files.sh`).
Fixtures have no hint comments. `grade.mjs` checks everything a vitest run or a regex can decide;
the rest (marked `llm` in its output) needs a judge.

```sh
node .claude/skills/unit-testing/evals/grade.mjs <run-dir> <case-name>   # <run-dir>/outputs has the fixture + *.test.ts
```

## Iteration 1 (2026-12-09, sonnet, 1 run per configuration)

| Case | With skill | Without skill |
|---|---|---|
| session-expiry-clock | 8/8 | 7/8 |
| repo-stars-fetch-retry | 7/7 | 6/7 |
| review-summary-fake-llm | 9/9 | 8/9 |
| **Pass rate** | **100%** | **87%** |

- Only `02-contract-comments` (a comment above every `expect`) separates the two: 3/3 with the skill, 0/3 without.
  It is a project rule; the model does not follow it on its own.
- Fixed clock, cleanup, fetch-only mocks, fake LLM provider, 404 without retry, boundary tests - both pass.
  They stay as regression guards but do not show the skill's value.
- 18 of 24 assertions are checked by code, 6 by a judge.
- Cost of the skill: +3.5 s and +2.4k tokens per run. One run is not a conclusion: use a 5-10 run series.

## Step 2 - the user case `stale-review-clock` (2026-12-09, sonnet, 1 run each)

Prompt: «Напиши юніт-тести для функції isReviewStale». Practices: fake timers + `setSystemTime`,
`useRealTimers` in `afterEach`, `isReviewStale` not mocked, a comment before every `expect`.

| Practice | With skill | Without skill |
|---|---|---|
| tests pass | ✓ 8/8 | ✓ 8/8 |
| fixed clock | ✓ | ✓ |
| real timers in afterEach | ✓ | ✓ |
| unit not mocked | ✓ | ✓ |
| comment before every expect | ✓ 8/8 | ✗ 0/8 |

As the lab predicts: the clock practices the model does on its own; the comment rule is a project rule
and appears only with the skill. All five checks are code checks (`grade.mjs`), no judge needed.
