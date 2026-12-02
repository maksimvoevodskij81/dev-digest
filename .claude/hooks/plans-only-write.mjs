#!/usr/bin/env node
// PreToolUse guard for the `planner` subagent: Write/Edit may only touch
// Markdown files under docs/plans/. Everything else is blocked (exit 2).
// Self-test: node .claude/hooks/plans-only-write.mjs --self-test
import { projectRoot, relToRoot, runHook } from './guard-utils.mjs';

export function check(root, filePath) {
  const rel = relToRoot(root, filePath);
  if (!rel) return `${filePath || '(no path)'} is outside the project`;
  if (!/^docs\/plans\/[^/]+(\/[^/]+)*\.md$/.test(rel)) {
    return `${rel} is not a Markdown file under docs/plans/ (the planner writes only its plan)`;
  }
  return null;
}

function selfTest() {
  const root = process.platform === 'win32' ? 'C:\\repo' : '/repo';
  const sep = process.platform === 'win32' ? '\\' : '/';
  const allow = ['/c/repo/docs/plans/msys.md'.replace('/c/repo', process.platform === 'win32' ? '/c/repo' : root), 'docs/plans/intent-layer.md', `${root}${sep}docs${sep}plans${sep}smart-diff.md`, 'docs/plans/sub/x.md'];
  const block = [
    'server/src/app.ts', 'docs/plans/x.ts', 'docs/plan.md', 'docs/plans/../../server/a.md',
    '../outside/docs/plans/x.md', '.claude/agents/planner.md', '', undefined, 'docs/plans/',
  ];
  let fail = 0;
  for (const p of allow) if (check(root, p)) { fail++; console.log('SHOULD ALLOW:', p, '->', check(root, p)); }
  for (const p of block) if (!check(root, p)) { fail++; console.log('SHOULD BLOCK:', p); }
  console.log(fail ? `${fail} failed` : `ok: ${allow.length} allowed, ${block.length} blocked`);
  process.exit(fail ? 1 : 0);
}

if (process.argv.includes('--self-test')) selfTest();
else runHook((p) => check(projectRoot(p), p.tool_input?.file_path ?? p.tool_input?.notebook_path), 'planner write guard');
