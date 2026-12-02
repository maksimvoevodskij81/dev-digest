import type { SmartDiffRole } from '@devdigest/shared';

/** Display order of the Smart Diff groups. */
export const SMART_DIFF_ROLE_ORDER: readonly SmartDiffRole[] = [
  'core',
  'tests',
  'wiring',
  'docs',
  'boilerplate',
];

/**
 * Classification rules, in check order (first match wins): boilerplate -> tests -> wiring -> docs.
 * `core` is the fallback. Paths are normalised (`/` separators, no leading `./`) before matching.
 * Globs are from docs/lab3/hw3-smart-diff.md:14-20. Root-anchored: dist, build, e2e, docs, .github, .claude.
 */
export const CLASSIFY_RULES: readonly { role: SmartDiffRole; patterns: readonly RegExp[] }[] = [
  {
    role: 'boilerplate',
    patterns: [
      /\.lock$/, // *.lock
      /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/, // pnpm-lock.yaml, package-lock.json, yarn.lock
      /(^|\/)(dist|build)\//, // dist/**, build/** at any depth (each package has its own build output)
      /(^|\/)__snapshots__\//, // **/__snapshots__/**
      /\.snap$/, // *.snap
      /(^|\/)[^/]*\.generated\.[^/]*$/, // *.generated.*
      /\.min\.js$/, // *.min.js
    ],
  },
  {
    role: 'tests',
    patterns: [
      /\.test\.tsx?$/, // **/*.test.ts(x), **/*.it.test.ts
      /\.spec\.ts$/, // **/*.spec.ts
      /(^|\/)(test|tests|__tests__)\//, // **/test/**, **/tests/**, **/__tests__/**
      /^e2e\//, // e2e/**
    ],
  },
  {
    role: 'wiring',
    patterns: [
      /(^|\/)index\.(ts|js)$/, // barrel index.ts / index.js
      /(^|\/)[^/]*\.config\.[^/]*$/, // *.config.*
      /(^|\/)tsconfig[^/]*\.json$/, // tsconfig*.json
      /(^|\/)\.eslintrc[^/]*$/, // .eslintrc*
      /(^|\/)\.env[^/]*$/, // .env*
      /(^|\/)docker-compose[^/]*\.yml$/, // docker-compose*.yml
      /^\.github\//, // .github/**
      /^\.claude\//, // .claude/**
    ],
  },
  {
    role: 'docs',
    patterns: [
      /\.md$/, // **/*.md
      /^docs\//, // docs/**
      /(^|\/)README[^/]*$/, // README*
      /(^|\/)CHANGELOG[^/]*$/, // CHANGELOG*
      /(^|\/)LICENSE$/, // LICENSE
    ],
  },
];
