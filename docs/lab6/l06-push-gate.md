# L06 extra: hard test gate before `git push`

**What:** a PreToolUse **command** hook (not a prompt hook) in `.claude/settings.json` ->
`.claude/hooks/push-test-gate.mjs`. On a Bash call that is a `git push`, it runs one fixed command,
`cd server && pnpm -s verify:l06` (eval scoring, snapshot, contracts; no model, ~2 s), and denies the
push (exit 2 + reason) when it is red. Every other Bash call passes untouched.

**Safety:** the command text is only matched by a regex, never executed or printed; the test command
is fixed in the script (`execFileSync`, no shell); the reason shows only vitest summary lines (max 12,
200 chars each), so env values and secrets cannot reach the transcript. `PUSH_GATE_SKIP=1` exists only
for a human in their own shell. Prompt review before push stays optional and separate.

## Caught case (2026-12-10)

Recorded on purpose to prove the gate, not yet a spontaneous catch:

- **What the agent tried:** `git push origin hw/l06-eval-pipeline` with an off-by-one change in
  `rangesOverlap` (`a1 < b2 && b1 < a2` - exclusive instead of inclusive line ranges, so a finding on
  the last line of an expected range would stop counting).
- **What stopped it:** `push-test-gate` -> `verify:l06 is red`, 6 of 161 tests failed
  (`ranges are inclusive and reordered`, `trials: a case passes only when all trials pass`, ...), exit 2;
  the push did not run. The change was reverted.

A spontaneous catch from later sessions will be appended here.
