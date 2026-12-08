import { describe, it, expect } from 'vitest';
import type { BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';
import {
  blastFact,
  buildFileFacts,
  buildGroundingIndex,
  firstLinkedIssueRef,
  missingSources,
  parseHunks,
  totals,
} from '../src/modules/brief/facts.js';

const repo = { owner: 'o', name: 'r' };

function blastResp(over: Partial<BlastRadiusResponse> = {}): BlastRadiusResponse {
  return {
    changed_symbols: [{ name: 'a', file: './src/a.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'a',
        callers: [
          { name: 'x', file: 'src/x.ts', line: 3 },
          { name: 'y', file: 'src/y.ts', line: 4 },
        ],
        endpoints_affected: ['GET /a'],
        crons_affected: [],
      },
    ],
    summary: 's',
    stats: { symbols: 1, callers: 2, endpoints: 1, crons: 0 },
    degraded: false,
    reason: null,
    repo_id: 'r1',
    repo_full_name: 'o/r',
    commit_sha: 'abc',
    max_callers_per_symbol: 10,
    ...over,
  };
}

describe('parseHunks (AC-30, AC-31)', () => {
  it('never returns body lines and keeps the heading', () => {
    const patch = [
      '@@ -1,2 +1,3 @@ function foo() {',
      ' context BODY_MARKER_123',
      '-removed BODY_MARKER_123',
      '+added BODY_MARKER_123',
      '+@@ -9,9 +9,9 @@ looks like a header but starts with plus',
      '\\ No newline at end of file',
    ].join('\n');
    const h = parseHunks(patch);
    expect(h.headers).toEqual(['@@ -1,2 +1,3 @@ function foo() {']);
    expect(JSON.stringify(h)).not.toContain('BODY_MARKER_123');
    expect(h.ranges).toEqual([{ start: 1, end: 3 }]);
  });

  it('a left-out count means 1', () => {
    const h = parseHunks('@@ -5 +5 @@');
    expect(h.ranges).toEqual([{ start: 5, end: 5 }]);
    expect(h.firstNewStart).toBe(5);
  });

  it('zero new-side count gives no range but firstNewStart 0', () => {
    const h = parseHunks('@@ -1,3 +0,0 @@');
    expect(h.ranges).toEqual([]);
    expect(h.firstNewStart).toBe(0);
    expect(h.headers).toHaveLength(1);
  });

  it('keeps first start apart from searchable ranges', () => {
    const h = parseHunks('@@ -10,2 +12,0 @@\n-x\n-y\n@@ -20,1 +30,4 @@\n+a');
    expect(h.firstNewStart).toBe(12);
    expect(h.ranges).toEqual([{ start: 30, end: 33 }]);
  });

  it('null / empty patch gives firstNewStart null', () => {
    expect(parseHunks(null).firstNewStart).toBeNull();
    expect(parseHunks('').headers).toEqual([]);
  });

  it('handles CRLF patches', () => {
    expect(parseHunks('@@ -1 +1 @@ h\r\n+a\r\n').headers).toEqual(['@@ -1 +1 @@ h']);
  });
});

describe('buildFileFacts / totals', () => {
  const files = buildFileFacts([
    { path: 'src/a.ts', additions: 3, deletions: 1, patch: '@@ -1 +1,3 @@' },
    { path: 'src/a.test.ts', additions: 2, deletions: 0, patch: null },
    { path: 'README.md', additions: 1, deletions: 1, patch: null },
  ]);
  it('assigns roles via the Smart Diff classifier', () => {
    expect(files.map((f) => f.role)).toEqual(['core', 'tests', 'docs']);
  });
  it('sums totals', () => {
    expect(totals(files)).toEqual({ files: 3, additions: 6, deletions: 2 });
  });
});

describe('blastFact (AC-37)', () => {
  it.each(['flag_off', 'index_failed', 'repo_too_large', 'no_data'] as const)('%s -> null', (reason) => {
    expect(blastFact(blastResp({ reason, degraded: true }))).toBeNull();
  });
  it('null response -> null', () => {
    expect(blastFact(null)).toBeNull();
  });
  it('index_partial -> partial fact', () => {
    const f = blastFact(blastResp({ reason: 'index_partial', degraded: true }));
    expect(f?.partial).toBe(true);
  });
  it('full -> not partial, callers in rank order', () => {
    const f = blastFact(blastResp());
    expect(f?.partial).toBe(false);
    expect(f?.downstream[0]?.callers.map((c) => c.name)).toEqual(['x', 'y']);
    expect(f?.downstream[0]?.endpoints).toEqual(['GET /a']);
  });
});

describe('firstLinkedIssueRef (D11, AC-38)', () => {
  it('picks #12 when it comes before the URL', () => {
    const r = firstLinkedIssueRef('Fixes #12, see https://github.com/o/r/issues/99', repo);
    expect(r).toEqual({ owner: 'o', name: 'r', number: 12 });
  });
  it('picks #99 when the URL comes first', () => {
    const r = firstLinkedIssueRef('See https://github.com/o/r/issues/99 and also #12', repo);
    expect(r?.number).toBe(99);
  });
  it('supports a cross-repo URL', () => {
    const r = firstLinkedIssueRef('Closes https://github.com/x/y/pull/7', repo);
    expect(r).toEqual({ owner: 'x', name: 'y', number: 7 });
  });
  it('ignores url-fragment hashes and empty bodies', () => {
    expect(firstLinkedIssueRef('see https://example.com/page#12', repo)).toBeNull();
    expect(firstLinkedIssueRef('', repo)).toBeNull();
    expect(firstLinkedIssueRef(null, repo)).toBeNull();
  });
});

describe('missingSources (AC-35..AC-38)', () => {
  const issue = { number: 1, title: 't', body: 'b' };
  const blast = blastFact(blastResp());
  it('lists everything in fixed order', () => {
    expect(
      missingSources({ intent: null, blast: null, specsCount: 0, linkedIssue: null, description: '  ' }),
    ).toEqual(['intent', 'blast', 'specs', 'linked_issue', 'description']);
  });
  it('lists only what is missing, in order', () => {
    expect(
      missingSources({
        intent: { intent: 'i', in_scope: [], out_of_scope: [] },
        blast,
        specsCount: 0,
        linkedIssue: null,
        description: 'text',
      }),
    ).toEqual(['specs', 'linked_issue']);
  });
  it('nothing missing', () => {
    expect(
      missingSources({
        intent: { intent: 'i', in_scope: [], out_of_scope: [] },
        blast,
        specsCount: 2,
        linkedIssue: issue,
        description: 'text',
      }),
    ).toEqual([]);
  });
});

describe('buildGroundingIndex (AC-40)', () => {
  const files = buildFileFacts([{ path: './src/a.ts', additions: 1, deletions: 0, patch: '@@ -1 +1 @@' }]);
  it('normalizes keys and collects blast files', () => {
    const idx = buildGroundingIndex(files, blastResp());
    expect([...idx.changed.keys()]).toEqual(['src/a.ts']);
    expect([...idx.blastFiles].sort()).toEqual(['src/a.ts', 'src/x.ts', 'src/y.ts']);
  });
  it('no blast -> empty blastFiles', () => {
    expect(buildGroundingIndex(files, null).blastFiles.size).toBe(0);
  });
});
