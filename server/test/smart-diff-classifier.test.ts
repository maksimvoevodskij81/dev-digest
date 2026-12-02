import { describe, it, expect } from 'vitest';
import { SmartDiffRole } from '@devdigest/shared';
import { classifyFile } from '../src/modules/smart-diff/classifier.js';
import { CLASSIFY_RULES, SMART_DIFF_ROLE_ORDER } from '../src/modules/smart-diff/constants.js';

type Row = [path: string, role: SmartDiffRole];

const rows: Row[] = [
  // boilerplate
  ['pnpm-lock.yaml', 'boilerplate'],
  ['package-lock.json', 'boilerplate'],
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['dist/a.js', 'boilerplate'],
  ['build/x', 'boilerplate'],
  ['a/__snapshots__/b.snap', 'boilerplate'],
  ['x.snap', 'boilerplate'],
  ['api.generated.ts', 'boilerplate'],
  ['vendor.min.js', 'boilerplate'],
  // tests
  ['a.test.ts', 'tests'],
  ['a.test.tsx', 'tests'],
  ['a.it.test.ts', 'tests'],
  ['a.spec.ts', 'tests'],
  ['server/test/x.ts', 'tests'],
  ['pkg/tests/x.py', 'tests'],
  ['src/__tests__/x.ts', 'tests'],
  ['e2e/flow.ts', 'tests'],
  // wiring
  ['src/index.ts', 'wiring'],
  ['lib/index.js', 'wiring'],
  ['vite.config.ts', 'wiring'],
  ['tsconfig.json', 'wiring'],
  ['tsconfig.build.json', 'wiring'],
  ['.eslintrc.cjs', 'wiring'],
  ['.env.example', 'wiring'],
  ['docker-compose.dev.yml', 'wiring'],
  ['.github/workflows/ci.yml', 'wiring'],
  ['.claude/agents/x.md', 'wiring'],
  // docs
  ['notes.md', 'docs'],
  ['docs/x.png', 'docs'],
  ['README', 'docs'],
  ['README.rst', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['LICENSE', 'docs'],
  // core
  ['server/src/modules/a/service.ts', 'core'],
  ['client/src/app/page.tsx', 'core'],
  // Windows separators and leading ./ are normalised
  ['server\\test\\x.ts', 'tests'],
  ['.\\docs\\x.png', 'docs'],
  ['./src/index.ts', 'wiring'],
  // Required edge cases pinning rule ORDER
  // boilerplate is checked before tests: a snapshot inside __tests__ is boilerplate, not tests
  ['__tests__/__snapshots__/x.snap', 'boilerplate'],
  // wiring is checked before docs: a .md under .claude/ is wiring, not docs
  ['.claude/skills/security/SKILL.md', 'wiring'],
  // tests is checked before docs: a .md under e2e/ is tests, not docs
  ['e2e/README.md', 'tests'],
];

// Nested build output in our packages: homework globs are dist/** and build/**.
const nestedBuildRows: Row[] = [
  ['server/dist/index.js', 'boilerplate'],
  ['client/build/x.js', 'boilerplate'],
];

describe('classifier constants', () => {
  it('display order is core, tests, wiring, docs, boilerplate', () => {
    // Groups are shown in this fixed order; the UI relies on it.
    expect(SMART_DIFF_ROLE_ORDER).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
  });

  it('rules are checked boilerplate -> tests -> wiring -> docs and use only contract roles', () => {
    // Rule order decides the edge cases; every role must exist in the shared enum.
    expect(CLASSIFY_RULES.map((r) => r.role)).toEqual(['boilerplate', 'tests', 'wiring', 'docs']);
    for (const r of CLASSIFY_RULES) expect(SmartDiffRole.options).toContain(r.role);
  });
});

describe('classifyFile path -> role', () => {
  it.each(rows)('%s -> %s', (path, role) => {
    // Each path maps to the role required by the Smart Diff grouping rules.
    expect(classifyFile(path)).toBe(role);
  });

  // Decision: dist/ and build/ match at any depth - each package builds into its own folder, and
  // build output must not reach core/wiring (server/dist/index.js would otherwise hit the barrel rule).
  describe('nested build output', () => {
    for (const [path, role] of nestedBuildRows) {
      it(`${path} -> ${role}`, () => {
        // Build output nested in a package dir must be boilerplate, not core/wiring.
        expect(classifyFile(path)).toBe(role);
      });
    }
  });
});
