#!/usr/bin/env node
// PreToolUse guard for read-only subagents (researcher, planner, reviewers).
// Allows only Bash commands that read: an allowlist of programs and git
// subcommands, no redirection to files, no command substitution, no write flags.
// Anything not explicitly allowed is blocked (exit 2 + reason on stderr).
// Self-test: node .claude/hooks/readonly-bash.mjs --self-test

const READ_PROGRAMS = new Set([
  'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'rg', 'find', 'pwd', 'cd',
  'sort', 'uniq', 'cut', 'tr', 'stat', 'file', 'du', 'tree', 'which', 'jq',
  'basename', 'dirname', 'realpath', 'echo', 'printf', 'true', 'date',
]);
const GIT_READ = new Set([
  'log', 'show', 'blame', 'diff', 'status', 'ls-files', 'ls-tree', 'grep',
  'rev-parse', 'shortlog', 'describe', 'cat-file', 'merge-base', 'rev-list',
  'branch', 'tag', 'remote',
]);
// Flags that make an otherwise-read command write, delete, or run code.
const FORBIDDEN_ARGS = [
  /^--output(=|$)/, /^-o$/, // git diff/log --output, rg/others writing to file
  /^-(d|D|m|M|c|C)$/, /^--(delete|move|copy|set-upstream-to|unset-upstream|edit-description)$/, // git branch/tag mutations
  /^-O/, /^--open-files-in-pager/, // git grep pager
  /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/, // find actions
  /^(add|rm|remove|rename|set-url|set-head|prune|update)$/, // git remote mutations
  /^--pre$/, // rg --pre runs a program
];
const ALLOWED_ENV = /^MSYS_NO_PATHCONV=1$/;

// --allow-tests (plan-verifier): the package's own typecheck/test scripts, as evidence.
const TEST_FORMS = [
  /^pnpm (typecheck|test)( |$)/, /^pnpm run (typecheck|test)( |$)/, /^pnpm exec vitest run( |$)/,
  /^npm (test)( |$)/, /^npm run (typecheck|test)( |$)/,
];
// Test-runner flags that write files (snapshot updates, report files).
const TEST_WRITE_ARGS = /^(-u|--update|--outputFile(=.*)?|--coverage(\..*)?|--watch|-w)$/;

function isAllowedTestRun(prog, args) {
  const line = [prog, ...args].join(' ');
  if (!TEST_FORMS.some((re) => re.test(line))) return false;
  return !args.some((a) => TEST_WRITE_ARGS.test(a.replace(/^["']|["']$/g, '')));
}

export function check(command, { allowTests = false } = {}) {
  if (typeof command !== 'string' || !command.trim()) return 'empty command';
  // Harmless discards are fine; strip them before looking for redirections.
  let cmd = command.replace(/\d?>\s*\/dev\/null/g, ' ').replace(/2>&1/g, ' ');
  if (/[`]|\$\(|<\(|>\(/.test(cmd)) return 'command substitution is not allowed';
  if (/>|<<|\btee\b/.test(cmd)) return 'redirection to a file is not allowed';
  for (const raw of cmd.split(/&&|\|\||;|\||\n/)) {
    const words = raw.trim().match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
    while (words.length && /^\w+=/.test(words[0])) {
      if (!ALLOWED_ENV.test(words[0])) return `env assignment ${words[0]} is not allowed`;
      words.shift();
    }
    if (!words.length) continue;
    const [prog, ...args] = words;
    if (allowTests && (prog === 'pnpm' || prog === 'npm')) {
      if (isAllowedTestRun(prog, args)) continue;
      return `${prog} ${args.join(' ')} is not an allowed typecheck/test run`;
    }
    if (prog === 'git') {
      // `git -C <dir>` only changes the working directory; allow it (repeatable).
      while (args[0] === '-C' && args.length > 1) args.splice(0, 2);
      const sub = args.find((a) => !a.startsWith('-'));
      if (args[0]?.startsWith('-')) return `git global options (${args[0]}) are not allowed`;
      if (!GIT_READ.has(sub)) return `git ${sub ?? ''} is not a read-only git command`;
    } else if (!READ_PROGRAMS.has(prog)) {
      return `${prog} is not on the read-only allowlist`;
    }
    const bad = args.find((a) => FORBIDDEN_ARGS.some((re) => re.test(a.replace(/^["']|["']$/g, ''))));
    if (bad) return `argument ${bad} can modify state`;
  }
  return null;
}

function selfTest() {
  const allow = [
    'git log --oneline -5', 'git show HEAD:server/package.json', 'git blame -L 1,20 a.ts',
    'MSYS_NO_PATHCONV=1 git show origin/main:a.ts', 'ls -la server && wc -l a.ts',
    'grep -rn foo server/src | head -20', 'find . -name "*.ts" -not -path "*/node_modules/*"',
    'git diff main...HEAD --stat 2>/dev/null', 'git branch -a', 'cd server && git status --short',
    'git -C server log --oneline -3', 'git -C ../x -C y diff --stat',
  ];
  const block = [
    'echo x > a.ts', 'cat a >> b', 'rm -rf server', 'git checkout -- .', 'git commit -m x',
    'git diff --output=x.patch', 'git branch -D main', 'find . -delete', 'find . -exec rm {} \\;',
    'sed -i s/a/b/ f', 'node -e "1"', 'npm install', 'echo $(rm x)', 'git -c core.pager=sh log',
    'GIT_EXTERNAL_DIFF=sh git diff', 'cat a | tee b', 'git remote add x y', 'xargs rm',
    'curl -o f http://x', 'git push', 'mv a b', 'cp a b', 'touch a',
    'git -C server commit -m x', 'git -C server -c core.pager=sh log', 'git -C server branch -D x',
    'for f in *; do rm $f; done',
  ];
  const allowTests = [
    "cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'",
    'cd client && pnpm test', 'cd reviewer-core && npm run typecheck && npm test', 'git diff --stat && pnpm run test',
  ];
  const blockTests = [
    'pnpm add zod', 'pnpm install', 'npm install', 'pnpm exec vitest run -u', 'pnpm test -- --update',
    'pnpm exec vitest run --outputFile=x.json', 'pnpm exec tsx a.ts', 'npm run build', 'pnpm dev',
    'pnpm test > out.txt', 'pnpm exec vitest', 'pnpm exec vitest run --coverage',
  ];
  let fail = 0;
  // Without --allow-tests even typecheck/test runs are blocked.
  for (const c of allowTests) if (!check(c)) { fail++; console.log('SHOULD BLOCK (no flag):', c); }
  for (const c of allowTests) if (check(c, { allowTests: true })) { fail++; console.log('SHOULD ALLOW (tests):', c, '->', check(c, { allowTests: true })); }
  for (const c of [...blockTests, ...block]) if (!check(c, { allowTests: true })) { fail++; console.log('SHOULD BLOCK (tests):', c); }
  for (const c of allow) if (check(c)) { fail++; console.log('SHOULD ALLOW:', c, '->', check(c)); }
  for (const c of block) if (!check(c)) { fail++; console.log('SHOULD BLOCK:', c); }
  console.log(fail ? `${fail} failed` : `ok: ${allow.length} allowed, ${block.length} blocked; --allow-tests: ${allowTests.length} allowed, ${blockTests.length + block.length} blocked`);
  process.exit(fail ? 1 : 0);
}

if (process.argv.includes('--self-test')) selfTest();
else {
  let input = '';
  process.stdin.on('data', (d) => (input += d));
  process.stdin.on('end', () => {
    let command;
    try { command = JSON.parse(input).tool_input?.command; } catch { /* fall through */ }
    const reason = check(command, { allowTests: process.argv.includes('--allow-tests') });
    if (reason) {
      process.stderr.write(`Blocked by read-only guard: ${reason}. This agent may only run read-only commands.`);
      process.exit(2);
    }
    process.exit(0);
  });
}
