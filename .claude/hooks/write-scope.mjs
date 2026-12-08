#!/usr/bin/env node
// PreToolUse guard for Write/Edit: the file must be inside the agent's write scope.
//   --scope=plans  implementation-planner: Markdown under docs/plans/, or a plan.md next to a spec in specs/
//   --scope=specs  spec-creator: Markdown under specs/ (root or <package>/specs/), never plan.md
//   --scope=tests  test-writer: test files and test folders (fixtures, __tests__)
//   --scope=docs   doc-writer:  Markdown, except .claude/, INSIGHTS.md, vendor/, node_modules/, clones
// Anything else, a missing/unknown scope or a path outside the repo is blocked (exit 2).
// Self-test: node .claude/hooks/write-scope.mjs --self-test
import { projectRoot, relToRoot, runHook } from './guard-utils.mjs';

const SCOPES = {
  plans: {
    allow: [/^docs\/plans\/([^/]+\/)*[^/]+\.md$/, /^((server|client|reviewer-core|e2e|mcp-server)\/)?specs\/([^/]+\/)+plan\.md$/],
    deny: [],
    what: 'a Markdown file under docs/plans/ or a plan.md in a specs/<feature>/ folder (the planner writes only its plan)',
  },
  specs: {
    allow: [/^((server|client|reviewer-core|e2e|mcp-server)\/)?specs\/([^/]+\/)*[^/]+\.md$/],
    deny: [/(^|\/)plan\.md$/],
    what: 'a Markdown spec under specs/ (root or <package>/specs/), not a plan.md',
  },
  tests: {
    allow: [
      /^(server|client|reviewer-core|e2e)\/.*\.(test|spec)\.(ts|tsx|mts)$/,
      /^(server|client|reviewer-core|e2e)\/(.*\/)?(__tests__|__fixtures__|fixtures|test|tests)\/.+\.(ts|tsx|mts|json|md|txt|diff|patch|sql)$/,
    ],
    deny: [/(^|\/)node_modules\//, /^server\/clones\//, /^server\/src\/db\/migrations\//, /(^|\/)vendor\/shared\//],
    what: 'a test file (*.test.ts[x], *.it.test.ts) or a file in a test/fixtures folder of a package',
  },
  docs: {
    allow: [/\.md$/],
    deny: [
      /^\.claude\//, /(^|\/)INSIGHTS\.md$/, /(^|\/)vendor\//, /(^|\/)node_modules\//,
      /^server\/clones\//, /^\.git\//, /(^|\/)(dist|\.next)\//,
    ],
    what: 'a Markdown doc (not .claude/, INSIGHTS.md, vendor/, node_modules/ or clones)',
  },
};

export function check(scopeName, root, filePath) {
  const scope = SCOPES[scopeName];
  if (!scope) return `unknown write scope "${scopeName}"`;
  const rel = relToRoot(root, filePath);
  if (!rel) return `${filePath || '(no path)'} is outside the project`;
  // relToRoot lower-cases on Windows; compare case-insensitively there.
  const flags = process.platform === 'win32' ? 'i' : '';
  const t = (re) => new RegExp(re.source, flags).test(rel);
  if (scope.deny.some(t) || !scope.allow.some(t)) return `${rel} is not ${scope.what}`;
  return null;
}

function selfTest() {
  const root = process.platform === 'win32' ? 'C:\\repo' : '/repo';
  const cases = {
    plans: {
      allow: ['docs/plans/intent-layer.md', 'docs/plans/sub/x.md', `${root}/docs/plans/a.md`, 'specs/2026-12-08-pr-brief/plan.md'],
      block: ['server/src/app.ts', 'docs/plans/x.ts', 'docs/plan.md', 'docs/plans/../../server/a.md', '../x/docs/plans/a.md', '', undefined, 'specs/2026-12-08-pr-brief/spec.md', 'specs/plan.md'],
    },
    specs: {
      allow: ['specs/2026-12-08-pr-brief/spec.md', 'specs/README.md', 'server/specs/x/spec.md', 'client/specs/pages.md'],
      block: ['specs/2026-12-08-pr-brief/plan.md', 'docs/plans/a.md', 'server/src/app.ts', 'specs/x.ts', '.claude/specs/a.md', 'specs/../server/a.md', '', undefined],
    },
    tests: {
      allow: [
        'server/src/modules/reviews/review.service.test.ts', 'server/test/reviews.it.test.ts',
        'client/src/components/Card/Card.test.tsx', 'reviewer-core/src/__tests__/run.test.ts',
        'server/test/fixtures/pr.diff', 'reviewer-core/test/fixtures/llm.json',
      ],
      block: [
        'server/src/modules/reviews/review.service.ts', 'client/src/app/page.tsx', 'server/package.json',
        'server/src/vendor/shared/x.test.ts', 'server/src/db/migrations/0001.test.ts',
        'server/node_modules/x/a.test.ts', 'vitest.config.ts', 'docs/a.test.ts', '.claude/hooks/x.test.ts',
      ],
    },
    docs: {
      allow: ['docs/lab3/intent-layer.md', 'server/AGENTS.md', 'client/src/components/README.md', 'README.md', 'docs/plans/a.md'],
      block: [
        'server/INSIGHTS.md', '.claude/agents/README.md', 'server/src/vendor/shared/README.md',
        'server/src/app.ts', 'docs/a.txt', 'client/node_modules/x/README.md', '../x.md', 'client/.next/a.md',
      ],
    },
  };
  let fail = 0, a = 0, b = 0;
  for (const [scope, { allow, block }] of Object.entries(cases)) {
    for (const p of allow) { a++; const r = check(scope, root, p); if (r) { fail++; console.log(`[${scope}] SHOULD ALLOW:`, p, '->', r); } }
    for (const p of block) { b++; if (!check(scope, root, p)) { fail++; console.log(`[${scope}] SHOULD BLOCK:`, p); } }
  }
  if (!check('nope', root, 'docs/a.md')) { fail++; console.log('SHOULD BLOCK unknown scope'); }
  console.log(fail ? `${fail} failed` : `ok: ${a} allowed, ${b + 1} blocked`);
  process.exit(fail ? 1 : 0);
}

const scopeArg = process.argv.find((a) => a.startsWith('--scope='))?.slice('--scope='.length);
if (process.argv.includes('--self-test')) selfTest();
else runHook((p) => check(scopeArg, projectRoot(p), p.tool_input?.file_path ?? p.tool_input?.notebook_path), `write guard (${scopeArg ?? 'no scope'})`);
