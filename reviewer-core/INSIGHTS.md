# reviewer-core insights

Append-only. Each entry: date, what, evidence (file:line). Only what is not obvious from the code.

## What Works

## What Doesn't Work

## Codebase Patterns

## Tool & Library Notes
- 2026-12-08 · reviewer-core tests that import server mocks need the `@devdigest/reviewer-core` alias in `reviewer-core/vitest.config.ts`: `server/src/adapters/mocks.ts` reaches `platform/structured.ts`, which imports this package; without it 3 files fail to load · evidence: reviewer-core/vitest.config.ts:10

## Decisions
- 2026-12-02 · The PR intent is model-generated from the PR body, so it is untrusted: the scope rule (`INTENT_SCOPE_RULE`) sits OUTSIDE `wrapUntrusted('intent', …)` as an instruction, only the intent text goes inside · evidence: reviewer-core/src/prompt.ts:145

## Recurring Errors & Fixes

## Session Notes
- 2026-12-08 · L05 project-doc renderer + OpenRouter structured policy · appended 1 entry (self alias for server mocks); 46/46
- 2026-12-02 · L03 Intent slot in review prompt (`ReviewInput.intent`, `## Intent` before the diff) · appended 1 entry (scope rule outside the untrusted wrapper)

## Open Questions
