---
name: untested-branches
description: Use when a PR adds or changes branching logic (if/else, switch, early return, try/catch, ternary). Flag every new branch that no test in the PR executes.
type: rubric
---

# Untested branches

For every branch the PR adds or changes in production code, find a test that drives
execution into it. A branch is covered only if a test **asserts** on its outcome — merely
calling the function on the happy path does not cover the `else`, the `catch` or the early return.

## Rules
0. Coverage is a team standard, not a judgement call: every uncovered branch is a finding.
   Do NOT decide that missing coverage is "acceptable" because the function is small or simple.
1. List the new/changed branches: `if`/`else`, `switch` cases, early `return`/`throw`,
   `catch`, `??`/`||` fallbacks, ternaries with side effects.
2. For each, look for a test whose input forces that branch and asserts the result.
3. Report each uncovered branch as its own finding with the line of the branch.
4. Severity: **CRITICAL** when the uncovered branch handles errors, auth/permissions,
   money or data deletion; otherwise **WARNING**.

## Good
```ts
export function discount(total: number, code?: string) {
  if (!code) return total;            // covered by "no code returns total"
  if (code === 'VIP') return total * 0.8; // covered by "VIP gets 20%"
  throw new Error('Unknown code');    // covered by "unknown code throws"
}
```

## Bad
```ts
// test only checks discount(100, 'VIP') === 80
// → `!code` early return and the `throw` branch are never executed: report both.
```
