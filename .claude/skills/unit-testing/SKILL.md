---
name: unit-testing
description: Rules for writing plain vitest unit tests (*.test.ts, not *.it.test.ts) in DevDigest - fixed clock, cleanup after each test, mocks only at I/O boundaries, LLM through a fake provider, no snapshots of dynamic output, a comment with the expected behaviour before every assertion. Use whenever you write, extend or review a *.test.ts file in server/, reviewer-core/ or client/ - also when the request is just "add tests for X" or "cover this function". Not for integration tests (*.it.test.ts, real Postgres) or browser e2e.
---

# unit-testing

A unit test exists to catch a real regression. It must be deterministic, hermetic and say what
behaviour it protects. These rules apply to every plain `*.test.ts` / `*.test.tsx` file.

## 1. Fixed clock
- Code that reads time (`Date.now()`, `new Date()`, timers, `setTimeout`, backoff) is tested with
  `vi.useFakeTimers()` and a fixed date: `vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))`.
- Advance time explicitly (`vi.advanceTimersByTime(ms)`, `await vi.advanceTimersByTimeAsync(ms)`),
  never wait for real time.
- No real clock: `Date.now()` / `new Date()` are fine only while fake timers are on (they return the
  pinned time); never read them before `vi.useFakeTimers()` or after `vi.useRealTimers()`.
- Random values (`Math.random()`, `crypto.randomUUID()`): pin them (inject or stub) or assert only
  their shape (`expect.any(String)`, a regex) - never compare with a hard-coded generated value.

## 2. Clean up after every test
- Whatever a test turns on, an `afterEach` turns off: `vi.useRealTimers()`, `vi.restoreAllMocks()`,
  `vi.unstubAllGlobals()` / `vi.unstubAllEnvs()`, closed servers and temp dirs.
- No state shared between tests through module-level variables; build fresh inputs in each test
  or in `beforeEach`.

## 3. Mock only I/O boundaries
- Replace only what leaves the process: network (`fetch`, GitHub), the LLM, git, the file system,
  the database. In server code use the fakes in `server/src/adapters/mocks.ts`.
- Never mock the unit under test or the pure helpers it calls. If you mock the function you are
  testing, the test proves nothing.
- Prefer passing a fake through a parameter or the DI container over `vi.mock()` of a whole module.

## 4. LLM through a fake provider
- The model is replaced at the provider interface (a fake `LlmProvider` / the mock adapter) that
  returns a fixed structured response. No real API key, no network.
- Assert on structure, not wording: the parsed fields, the number of items, severities, file
  paths - not the exact sentence the model wrote.
- Test both branches that matter: a valid response and an invalid / failing one.

## 5. No snapshots of dynamic output
- No `toMatchSnapshot()` / `toMatchInlineSnapshot()` for anything with time, ids, ordering from a
  map or model text. Assert the fields that matter explicitly.

## 6. A comment before every assertion
- Directly above each `expect(...)` write a one-line comment that states the expected behaviour in
  plain words, e.g. `// a review older than 7 days is stale`.
- The comment names the behaviour, not the code (`// returns true` is not enough). A test that would
  still pass with the feature removed is not a test.

## 7. What to cover
- One happy path plus the edges that matter: boundaries (exactly at a limit, one over), empty
  input, the error branch. No coverage chasing (see `TESTING.md`).

## Example
```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isExpired } from './session';

describe('isExpired', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('expires exactly at the TTL boundary', () => {
    const createdAt = new Date('2026-01-01T11:00:00Z');
    // a session created exactly one TTL (1 h) ago is expired
    expect(isExpired(createdAt, 60 * 60 * 1000)).toBe(true);
  });
});
```
