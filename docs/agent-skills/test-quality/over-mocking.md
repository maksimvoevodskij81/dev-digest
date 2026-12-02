---
name: over-mocking
description: Use when a PR adds tests with mocks, stubs or spies. Flag tests that mock the unit under test or assert only that mocks were called, so the real logic is never checked.
type: rubric
---

# Over-mocking

Mocks belong at the boundary (network, DB, clock, LLM). A test that mocks the code it is
supposed to verify, or only asserts on call counts, passes even when the logic is wrong.

## Rules
1. Flag a test that mocks a function/module **from the same file or module** as the unit under test.
2. Flag a test whose only assertions are `toHaveBeenCalled*` on mocks, with no assertion on
   the returned value, the persisted state or the HTTP response.
3. Flag mocks that return the exact value the test then asserts (the test checks the mock).
4. Prefer project mocks at the edge (in DevDigest: `server/src/adapters/mocks.ts`, mocked fetch in client tests).
5. Severity: **WARNING**; **CRITICAL** when the over-mocked test is the only test for a changed code path.

## Good
```ts
const repo = new InMemorySkillsRepo();          // boundary faked
const service = new SkillsService(repo);
await service.update(ws, id, { body: 'new' });
expect((await repo.get(id)).version).toBe(2);   // asserts real behaviour
```

## Bad
```ts
vi.spyOn(service, 'bumpVersion').mockReturnValue(2);
await service.update(ws, id, { body: 'new' });
expect(service.bumpVersion).toHaveBeenCalled();  // logic under test is mocked away
```
