import { describe, it, expect } from 'vitest';
import type { BriefModelOutput } from '@devdigest/shared/contracts/brief-api.js';
import { groundBrief } from '../src/modules/brief/grounding.js';
import type { FileHunks, GroundingIndex } from '../src/modules/brief/types.js';

const hunks = (ranges: [number, number][], firstNewStart: number | null): FileHunks => ({
  headers: [],
  ranges: ranges.map(([start, end]) => ({ start, end })),
  firstNewStart,
});

const index = (): GroundingIndex => ({
  changed: new Map([
    ['src/a.ts', hunks([[10, 20]], 10)],
    ['src/zero.ts', hunks([], 12)],
    ['src/start0.ts', hunks([], 0)],
    ['img/bin.png', hunks([], null)],
  ]),
  blastFiles: new Set(['src/caller.ts']),
});

const risk = (file_refs: string[], i = 0) => ({
  kind: 'k',
  title: `t${i}`,
  explanation: 'e',
  severity: 'low' as const,
  file_refs,
});
const out = (p: Partial<BriefModelOutput>): BriefModelOutput => ({
  summary: 's',
  risks: [],
  review_focus: [],
  ...p,
});
const focus = (file: string, line: number) => ({ file, line, reason: 'r' });

describe('groundBrief', () => {
  it('drops an invented path and a risk left with no refs, and counts both', () => {
    const g = groundBrief(
      out({ risks: [risk(['src/a.ts', 'nope.ts']), risk(['ghost.ts'], 1)] }),
      index(),
    );
    expect(g.risks).toHaveLength(1);
    expect(g.risks[0]!.file_refs).toEqual(['src/a.ts']);
    expect(g.dropped).toEqual({ risk_file_refs: 2, risks: 1, review_focus: 0 });
  });

  it('matches ./src/a.ts but not src\\a.ts or " src/a.ts"', () => {
    const g = groundBrief(
      out({ risks: [risk(['./src/a.ts']), risk(['src\\a.ts'], 1), risk([' src/a.ts'], 2)] }),
      index(),
    );
    expect(g.risks.map((r) => r.file_refs)).toEqual([['src/a.ts']]);
    expect(g.dropped.risks).toBe(2);
  });

  it('keeps a blast-only file and its line', () => {
    const g = groundBrief(
      out({ risks: [risk(['src/caller.ts'])], review_focus: [focus('src/caller.ts', 99)] }),
      index(),
    );
    expect(g.risks).toHaveLength(1);
    expect(g.review_focus).toEqual([{ file: 'src/caller.ts', line: 99, reason: 'r' }]);
  });

  it('keeps an in-range line and snaps an out-of-hunk line to firstNewStart', () => {
    const g = groundBrief(
      out({ review_focus: [focus('src/a.ts', 15), focus('src/a.ts', 500)] }),
      index(),
    );
    expect(g.review_focus.map((f) => f.line)).toEqual([15, 10]);
  });

  it('snaps to firstNewStart for a zero-count hunk file', () => {
    const g = groundBrief(out({ review_focus: [focus('src/zero.ts', 3)] }), index());
    expect(g.review_focus[0]!.line).toBe(12);
  });

  it('snaps firstNewStart 0 to 1', () => {
    const g = groundBrief(out({ review_focus: [focus('src/start0.ts', 7)] }), index());
    expect(g.review_focus[0]!.line).toBe(1);
  });

  it('keeps the line when the file has no hunks', () => {
    const g = groundBrief(out({ review_focus: [focus('img/bin.png', 7)] }), index());
    expect(g.review_focus[0]!.line).toBe(7);
  });

  it('drops an unknown focus file and counts it', () => {
    const g = groundBrief(out({ review_focus: [focus('x.ts', 1), focus('src/a.ts', 11)] }), index());
    expect(g.review_focus).toHaveLength(1);
    expect(g.dropped.review_focus).toBe(1);
  });

  it('caps 20 + 20 items to 8 + 10 and counts the capped ones', () => {
    const risks = Array.from({ length: 20 }, (_, i) => risk(['src/a.ts'], i));
    const review_focus = Array.from({ length: 20 }, () => focus('src/a.ts', 12));
    const g = groundBrief(out({ risks, review_focus }), index());
    expect(g.risks).toHaveLength(8);
    expect(g.risks.map((r) => r.title)).toEqual(risks.slice(0, 8).map((r) => r.title));
    expect(g.review_focus).toHaveLength(10);
    expect(g.dropped.risks).toBe(12);
    expect(g.dropped.review_focus).toBe(10);
  });

  it('clamps summary to 600 and explanation / reason to 300', () => {
    const g = groundBrief(
      out({
        summary: 'x'.repeat(700),
        risks: [{ ...risk(['src/a.ts']), explanation: 'y'.repeat(400) }],
        review_focus: [{ file: 'src/a.ts', line: 11, reason: 'z'.repeat(400) }],
      }),
      index(),
    );
    expect(g.summary).toHaveLength(600);
    expect(g.risks[0]!.explanation).toHaveLength(300);
    expect(g.review_focus[0]!.reason).toHaveLength(300);
  });

  it('gives empty lists for an all-invalid output (EC-7)', () => {
    const g = groundBrief(
      out({ risks: [risk(['a.ts']), risk(['b.ts'], 1)], review_focus: [focus('c.ts', 1)] }),
      index(),
    );
    expect(g.risks).toEqual([]);
    expect(g.review_focus).toEqual([]);
    expect(g.dropped).toEqual({ risk_file_refs: 2, risks: 2, review_focus: 1 });
  });
});
