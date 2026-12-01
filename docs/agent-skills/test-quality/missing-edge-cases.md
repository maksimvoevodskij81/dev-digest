---
name: missing-edge-cases
description: Use when a PR adds tests for functions that take collections, numbers, strings, dates or optional inputs. Flag tests that only cover the happy path and skip boundary values.
type: rubric
---

# Missing edge cases

A test suite that only checks one "typical" input is a happy-path suite. For each tested
function, check the boundaries its inputs can hit.

## Checklist per input type
- **Collections:** empty, one element, many, duplicates.
- **Numbers:** 0, negative, max/limit, off-by-one around a limit (`limit`, `limit+1`).
- **Strings:** empty, whitespace only, very long, unicode.
- **Optional / nullable:** `undefined`, `null`, missing field.
- **Dates/time:** month/year boundary, timezone, DST.
- **Async:** rejection, timeout, concurrent calls.

## Rules
1. Report a finding when a changed function has tests but none of them hit a boundary
   that the function's own code reacts to (a guard, a limit, a default).
2. Name the concrete missing input in the finding (e.g. "no test for `items = []`").
3. Severity: **WARNING**; **CRITICAL** if the function's code visibly mishandles that
   boundary (e.g. divides by `items.length`).

## Good
```ts
it('average of [] is 0', () => expect(avg([])).toBe(0));
it('average of [5] is 5', () => expect(avg([5])).toBe(5));
it('average of [1, 2] is 1.5', () => expect(avg([1, 2])).toBe(1.5));
```

## Bad
```ts
it('averages numbers', () => expect(avg([2, 4, 6])).toBe(4));
// avg = sum / items.length → avg([]) is NaN and no test catches it.
```
