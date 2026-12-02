---
name: flaky-tests
description: Use when a PR adds or changes tests that involve time, randomness, network, ordering or shared state. Flag patterns that make a test pass or fail non-deterministically.
type: rubric
---

# Flaky tests

A flaky test erodes trust in the whole suite. Look for non-determinism in new tests.

## Rules — flag these in test code from the diff
1. Real time: `Date.now()`, `new Date()`, `setTimeout`/`sleep` used for waiting → use fake timers or inject a clock.
2. Randomness without a seed: `Math.random()`, random ids used in assertions.
3. Real network / real external services (fetch to the internet, real LLM keys).
4. Order dependence: tests that rely on another test's side effects, shared mutable module state, missing cleanup.
5. Asserting on unordered data (DB rows without `ORDER BY`, object key order, `Set` iteration) as if ordered.
6. Arbitrary waits: `await wait(500)` instead of awaiting a condition (`findBy*`, `waitFor`).
7. Severity: **WARNING**; **CRITICAL** if the flakiness can hide a real failure (e.g. a retry loop that swallows errors).

## Good
```ts
vi.useFakeTimers();
vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
expect(formatAge(created)).toBe('2 days ago');
```

## Bad
```ts
await new Promise((r) => setTimeout(r, 300)); // hope the job finished
expect(rows[0].name).toBe('a');                // rows come back unordered
```
