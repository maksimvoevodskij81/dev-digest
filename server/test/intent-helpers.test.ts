import { describe, it, expect } from 'vitest';
import type { UnifiedDiff } from '@devdigest/shared';
import { MockGitClient } from '../src/adapters/mocks.js';
import {
  applyReferenceBudget,
  hunkHeadersByFile,
  isSafeRepoPath,
  parseReferences,
  savingsLogLine,
  tokenSavings,
  urlForLog,
  type ResolvedReference,
} from '../src/modules/intent/helpers.js';
import { MAX_GITHUB_REFS } from '../src/modules/intent/constants.js';

const repo = { owner: 'acme', name: 'app' };

describe('hunkHeadersByFile', () => {
  it('returns only @@ headers for the mock diff, never code lines', async () => {
    const diff = await new MockGitClient().diff();
    const out = hunkHeadersByFile(diff);
    // Behaviour: path and header are surfaced.
    expect(out).toEqual([{ path: 'src/config.ts', headers: ['@@ -10,3 +10,4 @@'] }]);
    // Behaviour: no added/removed/context code line leaks into headers.
    for (const h of out.flatMap((f) => f.headers)) {
      expect(h.startsWith('@@')).toBe(true);
      expect(h).not.toContain('stripeKey');
      expect(h).not.toContain('redisUrl');
    }
  });

  it('rebuilds headers from parsed hunks when raw has none', () => {
    const diff = {
      raw: '',
      files: [
        {
          path: 'a.ts',
          additions: 1,
          deletions: 0,
          hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 3 }],
        },
      ],
    } as unknown as UnifiedDiff;
    // Behaviour: fallback synthesises the header from hunk numbers.
    expect(hunkHeadersByFile(diff)).toEqual([{ path: 'a.ts', headers: ['@@ -1,2 +1,3 @@'] }]);
  });
});

describe('parseReferences', () => {
  it('classifies kinds, dedupes #N, keeps cross-repo owner/name, drops http://', () => {
    const body = [
      'Fixes #12 and #12 again.',
      'Cross: https://github.com/other/lib/issues/5',
      'Plan: docs/plan.md and [spec](./docs/spec.md)',
      'Page: https://example.com/doc.',
      'Insecure: http://example.com/bad',
    ].join('\n');
    const refs = parseReferences(body, repo);
    // Behaviour: duplicate #12 collapses into one same-repo ref.
    expect(refs.filter((r) => r.kind === 'github' && r.number === 12)).toEqual([
      { kind: 'github', owner: 'acme', name: 'app', number: 12 },
    ]);
    // Behaviour: cross-repo URL keeps its own owner/name.
    expect(refs).toContainEqual({ kind: 'github', owner: 'other', name: 'lib', number: 5 });
    // Behaviour: file paths are found (./ normalised).
    expect(refs).toContainEqual({ kind: 'repo-file', path: 'docs/plan.md' });
    expect(refs).toContainEqual({ kind: 'repo-file', path: 'docs/spec.md' });
    // Behaviour: https URL kept (trailing dot trimmed); http:// dropped.
    expect(refs).toContainEqual({ kind: 'url', url: 'https://example.com/doc' });
    expect(refs.some((r) => r.kind === 'url' && r.url.startsWith('http://'))).toBe(false);
  });

  it('caps github refs at MAX_GITHUB_REFS', () => {
    const body = Array.from({ length: 20 }, (_, i) => `#${i + 1}`).join(' ');
    // Behaviour: a body with many #N cannot fan out unbounded API calls.
    expect(parseReferences(body, repo).filter((r) => r.kind === 'github')).toHaveLength(MAX_GITHUB_REFS);
  });

  it('returns nothing for a null body', () => {
    // Behaviour: absent description yields no refs (R9 path).
    expect(parseReferences(null, repo)).toEqual([]);
  });
});

describe('isSafeRepoPath', () => {
  it.each(['../x.md', '/etc/x.md', 'C:\\x.md', 'docs\\..\\x.md', 'file://x.md', 'a/../../x.md', ''])(
    'rejects %j',
    (p) => {
      // Behaviour: traversal / absolute / scheme paths never reach git.readFile.
      expect(isSafeRepoPath(p)).toBe(false);
    },
  );

  it('accepts a plain relative path', () => {
    // Behaviour: normal docs paths stay usable.
    expect(isSafeRepoPath('docs/plan.md')).toBe(true);
  });
});

describe('applyReferenceBudget', () => {
  const ref = (n: number): ResolvedReference => ({ kind: 'url', source: `s${n}`, content: 'x'.repeat(n) });

  it('keeps everything and flags nothing when under budget', () => {
    const r = applyReferenceBudget([ref(10), ref(10)], 100);
    // Behaviour: no truncation flag when all fits.
    expect(r).toMatchObject({ truncated: false, droppedCount: 0 });
    expect(r.refs).toHaveLength(2);
  });

  it('truncates the overflowing ref and drops the rest, flagging truncated', () => {
    const r = applyReferenceBudget([ref(10), ref(50), ref(5)], 20);
    // Behaviour: overflow is cut, later refs dropped and counted.
    expect(r.truncated).toBe(true);
    expect(r.droppedCount).toBe(1);
    expect(r.refs).toHaveLength(2);
    expect(r.refs[1]!.content.startsWith('x'.repeat(10))).toBe(true);
    expect(r.refs[1]!.content.length).toBeLessThan(50);
  });
});

describe('token savings', () => {
  it('computes savings and the log line mentions "saved"', () => {
    const count = (s: string): number => s.length;
    const s = tokenSavings('x'.repeat(100), 'x'.repeat(20), count);
    // Behaviour: 80 of 100 tokens saved = 80%.
    expect(s).toEqual({ fullDiffTokens: 100, inputTokens: 20, savedTokens: 80, savedPct: 80 });
    // Behaviour: operator log line advertises the saving.
    expect(savingsLogLine(s, 0)).toContain('saved');
  });
});

describe('urlForLog', () => {
  it.each([
    ['https://example.com/a/b?token=t#frag', 'https://example.com/a/b'],
    ['https://user:pass@example.com/x', 'https://example.com/x'],
    ['not a url', '[invalid url]'],
  ])('%s -> %s', (raw, expected) => {
    // Logs keep origin + path only; query, fragment and credentials are dropped.
    expect(urlForLog(raw)).toBe(expected);
  });
});
