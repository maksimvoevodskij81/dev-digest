#!/usr/bin/env node
// PreToolUse command hook (main session): hard test gate before `git push`.
// L06 homework extra. A mechanical gate, not a prompt review: on a Bash call that is a
// `git push`, it runs ONE fixed test command (server `pnpm verify:l06`: eval scoring,
// snapshot, contracts - no model, ~2 s) and denies the push when it is red.
// Safety: the command text is only matched, never executed or echoed; the test command and
// its arguments are fixed here (execFileSync, no shell); output is reduced to vitest summary
// lines, so env values or secrets cannot leak into the transcript.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { runHook, projectRoot } from './guard-utils.mjs';

const TIMEOUT_MS = 180_000;
const GIT_PUSH = /(^|[\s;&|(])git(\s+-C\s+\S+|\s+-c\s+\S+)*\s+push(\s|$)/;
const SUMMARY = /(FAIL|×|✗|Test Files|Tests\s|Error:)/;

export function isGitPush(command) {
  return typeof command === 'string' && GIT_PUSH.test(command);
}

function decide(payload) {
  if (payload.tool_name !== 'Bash') return null;
  if (!isGitPush(payload.tool_input?.command)) return null;
  if (process.env.PUSH_GATE_SKIP === '1') return null; // set by a human in their own shell only

  const server = path.join(projectRoot(payload), 'server');
  try {
    execFileSync('pnpm', ['-s', 'verify:l06'], {
      cwd: server,
      timeout: TIMEOUT_MS,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });
    return null;
  } catch (e) {
    const out = `${e.stdout ?? ''}\n${e.stderr ?? ''}`;
    const lines = out
      .split('\n')
      .map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim())
      .filter((l) => SUMMARY.test(l))
      .slice(0, 12)
      .map((l) => l.slice(0, 200));
    const why = e.code === 'ETIMEDOUT' || e.signal ? 'verify:l06 timed out' : 'verify:l06 is red';
    return `${why} - fix the tests before pushing.\n${lines.join('\n')}`;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) runHook(decide, 'push-test-gate');
