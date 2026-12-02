import { describe, it, expect } from 'vitest';
import { SmartDiff } from '@devdigest/shared';
import { SmartDiffResponse } from '@devdigest/shared/contracts/review-api.js';
import { buildSmartDiff, selectLatestReviews } from '../src/modules/smart-diff/helpers.js';
import type { ReviewRow } from '../src/db/rows.js';

type Row = { review: ReviewRow; findings: { id: string }[] };
const row = (id: string, agentId: string | null, at: string, kind = 'review'): Row => ({
  review: { id, agentId, kind, createdAt: new Date(at) } as unknown as ReviewRow,
  findings: [{ id: `f-${id}` }],
});
const ids = (rows: Row[]) => rows.map((r) => r.review.id).sort();

describe('selectLatestReviews', () => {
  it('keeps only the newest review per agent', () => {
    const out = selectLatestReviews([
      row('a-old', 'A', '2026-01-01T00:00:00Z'),
      row('a-new', 'A', '2026-01-03T00:00:00Z'),
      row('b-old', 'B', '2026-01-02T00:00:00Z'),
      row('b-new', 'B', '2026-01-04T00:00:00Z'),
      row('a-mid', 'A', '2026-01-02T00:00:00Z'),
    ]);
    // Protects "latest per agent": stale reviews must not contribute finding lines.
    expect(ids(out)).toEqual(['a-new', 'b-new']);
  });

  it('drops summary rows and buckets null-agent reviews together', () => {
    const out = selectLatestReviews([
      row('sum', 'A', '2026-01-09T00:00:00Z', 'summary'),
      row('n1', null, '2026-01-01T00:00:00Z'),
      row('n2', null, '2026-01-02T00:00:00Z'),
    ]);
    // Protects: non-review kinds are ignored even if newest; null agent is one bucket.
    expect(ids(out)).toEqual(['n2']);
  });
});

describe('buildSmartDiff', () => {
  const files = [
    { path: 'src/a.ts', additions: 3, deletions: 1 },
    { path: 'src/b.ts', additions: 2, deletions: 0 },
    { path: 'pnpm-lock.yaml', additions: 10, deletions: 5 },
  ];

  it('always returns 5 groups in order, keeps file order, sums total_lines and validates against the contract', () => {
    const out = buildSmartDiff(files, []);
    // Protects the group order/presence the client renders, including empty groups.
    expect(out.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    expect(out.groups[1]!.files).toEqual([]);
    // Protects within-group order = input order.
    expect(out.groups[0]!.files.map((f) => f.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(out.groups[4]!.files.map((f) => f.path)).toEqual(['pnpm-lock.yaml']);
    // Protects split_suggestion: total is additions+deletions, never flagged too big.
    expect(out.split_suggestion).toEqual({ too_big: false, total_lines: 21, proposed_splits: [] });
    // Protects the contract (P2): the response must pass the route's response schema.
    expect(SmartDiff.parse(out)).toEqual(out);
    expect(SmartDiffResponse.safeParse(out).success).toBe(true);
  });

  it('returns sorted unique finding_lines per file and ignores findings for unknown paths', () => {
    const out = buildSmartDiff(files, [
      { file: 'src/a.ts', startLine: 30 },
      { file: 'src/a.ts', startLine: 4 },
      { file: 'src/a.ts', startLine: 30 },
      { file: 'src/not-in-pr.ts', startLine: 1 },
    ]);
    const a = out.groups[0]!.files.find((f) => f.path === 'src/a.ts')!;
    // Protects gutter markers: ascending, de-duplicated lines.
    expect(a.finding_lines).toEqual([4, 30]);
    // Protects: foreign-path findings create no files and no lines elsewhere.
    expect(out.groups.flatMap((g) => g.files).map((f) => f.path).sort()).toEqual([
      'pnpm-lock.yaml',
      'src/a.ts',
      'src/b.ts',
    ]);
    expect(out.groups[0]!.files.find((f) => f.path === 'src/b.ts')!.finding_lines).toEqual([]);
  });
});
