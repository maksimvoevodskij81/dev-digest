#!/usr/bin/env node
// PreToolUse guard for the `implementer` subagent (defense in depth, not a sandbox).
// - Write/Edit: blocks the repo's do-not-touch paths (AGENTS.md) and anything
//   outside the project. New files in vendor/shared/ are allowed; existing ones are not.
// - Bash: blocks git history/branch mutations (the main session commits),
//   dependency changes, reading secrets, recursive deletes, and shell writes
//   into protected paths.
// Self-test: node .claude/hooks/implementer-guard.mjs --self-test
import fs from 'node:fs';
import path from 'node:path';
import { projectRoot, relToRoot, runHook } from './guard-utils.mjs';

// Case-insensitive on purpose: on Windows `Server/SRC/...` is the same file.
const PROTECTED = [
  [/^server\/src\/db\/migrations\//i, 'migrations are generated, never hand-edited'],
  [/(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/i, 'lock files change only via the package manager'],
  [/(^|\/)\.env(\.|$)/i, '.env files hold secrets'],
  [/^server\/clones\//i, 'server/clones/ is runtime data'],
  [/^\.claude\//i, 'agents may not edit their own guardrails'],
  [/^\.git\//i, '.git internals'],
];
const VENDOR_SHARED = /^(server|client)\/src\/vendor\/shared\//i;

export function checkPath(root, filePath, exists = (p) => fs.existsSync(p)) {
  const rel = relToRoot(root, filePath);
  if (!rel) return `${filePath || '(no path)'} is outside the project`;
  for (const [re, why] of PROTECTED) if (re.test(rel)) return `${rel}: ${why}`;
  if (VENDOR_SHARED.test(rel) && exists(path.resolve(root, filePath))) {
    return `${rel}: existing vendor/shared contracts are never edited (add a NEW file instead)`;
  }
  return null;
}

const GIT_MUTATING = /^(commit|push|pull|fetch|reset|checkout|switch|restore|rebase|merge|cherry-pick|revert|stash|clean|tag|branch|remote|worktree|am|apply|gc|filter-branch|update-ref|config)$/;
const PKG_MUTATING = /^(add|install|i|ci|remove|rm|uninstall|un|update|up|upgrade|link|unlink|prune|dedupe|import|publish)$/;
const SECRET_FILE = /(^|[\s/"'=])(\.env(\.[\w.-]+)?|secrets\.json)(["'\s]|$)/;
const WRITE_OP = />|\btee\b|\bsed\s+(-\w*i|--in-place)|\b(mv|cp|rm|touch|truncate|ln)\b/;
const PROTECTED_IN_CMD = /db[\\/]migrations|vendor[\\/]shared|pnpm-lock\.yaml|package-lock\.json|server[\\/]clones|\.claude[\\/]|\.git[\\/]/;

export function checkCommand(command) {
  if (typeof command !== 'string' || !command.trim()) return 'empty command';
  if (SECRET_FILE.test(command)) return 'commands touching .env / secrets.json are not allowed (never print keys)';
  const cmd = command.replace(/\d?>\s*\/dev\/null/g, ' ').replace(/2>&1/g, ' ');
  if (WRITE_OP.test(cmd) && PROTECTED_IN_CMD.test(cmd)) return 'shell writes into a protected path are not allowed';
  for (const raw of cmd.split(/&&|\|\||;|\||\n/)) {
    const words = raw.trim().match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
    while (words.length && /^\w+=/.test(words[0])) words.shift();
    const [prog, ...args] = words;
    if (!prog) continue;
    if (prog === 'git') {
      const rest = [...args];
      while (rest[0] === '-C' && rest.length > 1) rest.splice(0, 2);
      if (rest[0]?.startsWith('-')) return `git global options (${rest[0]}) are not allowed`;
      if (GIT_MUTATING.test(rest[0] ?? '')) return `git ${rest[0]} is reserved for the main session (it commits after review)`;
    }
    if (/^(pnpm|npm|yarn|bun)$/.test(prog) && PKG_MUTATING.test(args.find((a) => !a.startsWith('-')) ?? '')) {
      return `${prog} ${args.join(' ')} changes dependencies/lock files; report the need instead`;
    }
    if (prog === 'npx' || prog === 'pnpx' || (prog === 'pnpm' && args[0] === 'dlx')) {
      return `${prog} downloads and runs arbitrary packages; use the package's own scripts`;
    }
    if (prog === 'rm' && args.some((a) => /^-\w*[rR]/.test(a) || a === '--recursive')) return 'recursive rm is not allowed';
  }
  return null;
}

function selfTest() {
  const root = process.platform === 'win32' ? 'C:\\repo' : '/repo';
  const existing = new Set(['server/src/vendor/shared/contracts.ts'].map((p) => path.resolve(root, p)));
  const exists = (p) => existing.has(p);
  const allowPaths = ['server/src/modules/x/service.ts', 'client/src/app/page.tsx', 'server/src/vendor/shared/new-contract.ts', 'docs/plans/a.md'];
  const blockPaths = [
    'server/src/db/migrations/0012_x.sql', 'pnpm-lock.yaml', 'server/package-lock.json', '.env', 'server/.env.local',
    'server/clones/repo/a.ts', '.claude/hooks/implementer-guard.mjs', 'server/src/vendor/shared/contracts.ts',
    '../other/a.ts', '.git/config', 'Server/SRC/DB/Migrations/0012_x.sql', 'PNPM-LOCK.yaml', '.Claude/agents/x.md',
  ];
  const allowCmds = [
    "cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'", 'cd client && pnpm test', 'pnpm typecheck',
    'cd reviewer-core && npm test', 'git status --short', 'git diff --stat', 'git -C server log -3', 'rm server/src/old.ts',
    'pnpm db:generate', 'ls server/src/db/migrations', 'echo ok > /dev/null', 'node scripts/x.mjs',
  ];
  const blockCmds = [
    'git commit -m x', 'git push', 'git -C server reset --hard', 'git checkout -- .', 'git stash', 'git -c x=y status',
    'pnpm add zod', 'npm install', 'pnpm i', 'npx some-pkg', 'cat server/.env', 'type .env', 'cat ~/.devdigest/secrets.json',
    'rm -rf server/src', 'echo x > server/src/db/migrations/0001.sql', "sed -i 's/a/b/' server/src/vendor/shared/x.ts",
    'cp a.ts .claude/hooks/x.mjs', 'echo x >> pnpm-lock.yaml',
  ];
  let fail = 0;
  for (const p of allowPaths) if (checkPath(root, p, exists)) { fail++; console.log('SHOULD ALLOW path:', p, '->', checkPath(root, p, exists)); }
  for (const p of blockPaths) if (!checkPath(root, p, exists)) { fail++; console.log('SHOULD BLOCK path:', p); }
  for (const c of allowCmds) if (checkCommand(c)) { fail++; console.log('SHOULD ALLOW cmd:', c, '->', checkCommand(c)); }
  for (const c of blockCmds) if (!checkCommand(c)) { fail++; console.log('SHOULD BLOCK cmd:', c); }
  const a = allowPaths.length + allowCmds.length, b = blockPaths.length + blockCmds.length;
  console.log(fail ? `${fail} failed` : `ok: ${a} allowed, ${b} blocked`);
  process.exit(fail ? 1 : 0);
}

if (process.argv.includes('--self-test')) selfTest();
else runHook((p) => {
  if (p.tool_name === 'Bash') return checkCommand(p.tool_input?.command);
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(p.tool_name)) {
    return checkPath(projectRoot(p), p.tool_input?.file_path ?? p.tool_input?.notebook_path);
  }
  return null;
}, 'implementer guard');
