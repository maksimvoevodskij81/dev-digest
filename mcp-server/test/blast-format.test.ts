import { describe, expect, it } from 'vitest';
import { compactBlast } from '../src/format.js';
import type { BlastRadius } from '../src/types.js';

const blast = (over: Partial<BlastRadius> = {}): BlastRadius => ({
  changed_symbols: [
    { name: 'rowsToSettings', file: 'server/a.ts', kind: 'function' },
    { name: 'unused', file: 'server/b.ts', kind: 'function' },
  ],
  downstream: [
    {
      symbol: 'rowsToSettings',
      callers: [
        { name: 'getSettings', file: 'server/routes.ts', line: 12 },
        { name: 'init', file: 'server/z.ts', line: 3 },
      ],
      endpoints_affected: ['GET /settings'],
      crons_affected: [],
    },
  ],
  summary: '1 symbol, 2 callers',
  stats: { symbols: 2, callers: 2, endpoints: 1, crons: 0 },
  degraded: false,
  reason: null,
  repo_id: 'r1',
  max_callers_per_symbol: 20,
  ...over,
});

describe('compactBlast', () => {
  it('keeps route order and counts', () => {
    const b = blast({
      downstream: [
        { symbol: 'zeta', callers: [{ name: 'c', file: 'z.ts', line: 1 }], endpoints_affected: [], crons_affected: [] },
        { symbol: 'alpha', callers: [{ name: 'd', file: 'a.ts', line: 2 }], endpoints_affected: ['GET /x'], crons_affected: ['nightly'] },
      ],
      stats: { symbols: 9, callers: 7, endpoints: 5, crons: 3 },
    });
    const c = compactBlast(b);
    expect(c.symbols.map((s) => s.symbol)).toEqual(['zeta', 'alpha']);
    expect(c.stats).toEqual({ symbols: 9, callers: 7, endpoints: 5, crons: 3 });
    expect(c.symbols[1]).toMatchObject({ endpoints: ['GET /x'], crons: ['nightly'] });
    expect(c.limit).toBe(20);
    expect(c.summary).toBe('1 symbol, 2 callers');
  });

  it('formats callers as file:line (name)', () => {
    expect(compactBlast(blast()).symbols[0]!.callers).toEqual([
      'server/routes.ts:12 (getSettings)',
      'server/z.ts:3 (init)',
    ]);
  });

  it('lists changed symbols without callers', () => {
    expect(compactBlast(blast()).no_callers).toEqual(['unused']);
    const empty = compactBlast(blast({ downstream: [{ symbol: 'unused', callers: [], endpoints_affected: [], crons_affected: [] }] }));
    expect(empty.no_callers).toEqual(['rowsToSettings', 'unused']);
  });

  it('passes degraded and reason through', () => {
    const c = compactBlast(blast({ degraded: true, reason: 'index_partial' }));
    expect(c.degraded).toBe(true);
    expect(c.reason).toBe('index_partial');
  });
});
