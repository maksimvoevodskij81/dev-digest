import { describe, it, expect } from 'vitest';
import { BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';
import { buildBlastResponse, resolveDegraded } from '../src/modules/blast/helpers.js';
import { MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';
import type { BlastCallerRow, BlastResult } from '../src/modules/repo-intel/types.js';

const state = { status: 'full' as const, lastIndexedSha: 'idx123', degradedReason: undefined };

const caller = (file: string, via: string, over: Partial<BlastCallerRow> = {}): BlastCallerRow => ({
  file,
  symbol: `fn_${file}`,
  viaSymbol: via,
  line: 10,
  rank: 1,
  ...over,
});

const base = (over: Partial<BlastResult> = {}): BlastResult => ({
  changedSymbols: [{ file: 'src/a.ts', name: 'alpha', kind: 'function' }],
  callers: [],
  impactedEndpoints: [],
  ...over,
});

const run = (blast: BlastResult, st: Parameters<typeof buildBlastResponse>[0]['state'] = state, headSha = 'head456') => {
  const res = buildBlastResponse({ blast, state: st, repoId: 'r1', repoFullName: 'o/r', headSha });
  expect(() => BlastRadiusResponse.parse(res)).not.toThrow();
  return res;
};

describe('buildBlastResponse', () => {
  it('shows the endpoints of a changed controller even when no code calls it', () => {
    const res = run(
      base({
        changedSymbols: [
          { file: 'Tags.cs', name: 'Put', kind: 'method' },
          { file: 'Tags.cs', name: 'TagsController', kind: 'class' },
        ],
        factsByFile: { 'Tags.cs': { endpoints: ['PUT /tags'], crons: [] } },
      }),
    );
    // expected: one group, on the class of the file
    expect(res.downstream).toEqual([{ symbol: 'TagsController', callers: [], endpoints_affected: ['PUT /tags'], crons_affected: [] }]);
    // expected: the counter above the list agrees
    expect(res.stats.endpoints).toBe(1);
  });

  it('groups flat callers by viaSymbol', () => {
    const res = run(
      base({
        changedSymbols: [
          { file: 'src/a.ts', name: 'alpha', kind: 'function' },
          { file: 'src/b.ts', name: 'beta', kind: 'function' },
        ],
        callers: [caller('src/x.ts', 'alpha'), caller('src/y.ts', 'beta'), caller('src/z.ts', 'alpha')],
      }),
    );
    expect(res.downstream.map((d) => [d.symbol, d.callers.length]).sort()).toEqual([
      ['alpha', 2],
      ['beta', 1],
    ]);
    expect(res.downstream.find((d) => d.symbol === 'alpha')!.callers[0]).toEqual({
      name: 'fn_src/x.ts',
      file: 'src/x.ts',
      line: 10,
    });
  });

  it('drops callers in the declaring file', () => {
    const res = run(base({ callers: [caller('src/a.ts', 'alpha'), caller('src/x.ts', 'alpha')] }));
    expect(res.downstream[0]!.callers.map((c) => c.file)).toEqual(['src/x.ts']);
  });

  it('caps callers per symbol at MAX_CALLERS_PER_SYMBOL', () => {
    const callers = Array.from({ length: 25 }, (_, i) => caller(`src/c${i}.ts`, 'alpha', { rank: i }));
    const res = run(base({ callers }));
    expect(res.downstream[0]!.callers).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(res.downstream[0]!.callers[0]!.file).toBe('src/c24.ts');
    expect(res.stats.callers).toBe(20);
    expect(res.max_callers_per_symbol).toBe(MAX_CALLERS_PER_SYMBOL);
  });

  it('dedupes same file+caller', () => {
    const res = run(
      base({
        callers: [
          caller('src/x.ts', 'alpha', { line: 30 }),
          caller('src/x.ts', 'alpha', { line: 5 }),
          caller('src/x.ts', 'alpha', { symbol: 'other', line: 7 }),
        ],
      }),
    );
    const cs = res.downstream[0]!.callers;
    expect(cs).toHaveLength(2);
    expect(cs.find((c) => c.name === 'fn_src/x.ts')!.line).toBe(5);
  });

  it('attributes endpoints and crons from factsByFile per group', () => {
    const res = run(
      base({
        changedSymbols: [
          { file: 'src/a.ts', name: 'alpha', kind: 'function' },
          { file: 'src/b.ts', name: 'beta', kind: 'function' },
        ],
        callers: [caller('src/x.ts', 'alpha'), caller('src/y.ts', 'beta')],
        factsByFile: {
          'src/x.ts': { endpoints: ['GET /x', 'GET /a'], crons: ['0 * * * *'] },
          'src/y.ts': { endpoints: ['GET /x'], crons: [] },
        },
      }),
    );
    const alpha = res.downstream.find((d) => d.symbol === 'alpha')!;
    const beta = res.downstream.find((d) => d.symbol === 'beta')!;
    expect(alpha.endpoints_affected).toEqual(['GET /a', 'GET /x']);
    expect(beta.endpoints_affected).toEqual(['GET /x']);
    expect(beta.crons_affected).toEqual([]);
    expect(res.stats.endpoints).toBe(2); // union over groups
    expect(res.stats.crons).toBe(1);
  });

  it('keeps crons separate from endpoints', () => {
    const res = run(
      base({
        callers: [caller('src/x.ts', 'alpha')],
        factsByFile: { 'src/x.ts': { endpoints: ['GET /x'], crons: ['*/5 * * * *'] } },
      }),
    );
    expect(res.downstream[0]!.endpoints_affected).toEqual(['GET /x']);
    expect(res.downstream[0]!.crons_affected).toEqual(['*/5 * * * *']);
  });

  it('sorts downstream by max caller rank', () => {
    const res = run(
      base({
        changedSymbols: [
          { file: 'src/a.ts', name: 'alpha', kind: 'function' },
          { file: 'src/b.ts', name: 'beta', kind: 'function' },
        ],
        callers: [caller('src/x.ts', 'alpha', { rank: 1 }), caller('src/y.ts', 'beta', { rank: 9 })],
      }),
    );
    expect(res.downstream.map((d) => d.symbol)).toEqual(['beta', 'alpha']);
  });

  it('omits symbols without callers but counts them in stats.symbols', () => {
    const res = run(
      base({
        changedSymbols: [
          { file: 'src/a.ts', name: 'alpha', kind: 'function' },
          { file: 'src/b.ts', name: 'beta', kind: 'function' },
        ],
        callers: [caller('src/x.ts', 'alpha'), caller('src/b.ts', 'beta')],
      }),
    );
    expect(res.downstream.map((d) => d.symbol)).toEqual(['alpha']);
    expect(res.changed_symbols).toHaveLength(2);
    expect(res.stats.symbols).toBe(2);
  });

  it('builds a numeric summary string', () => {
    const res = run(
      base({
        callers: [caller('src/x.ts', 'alpha'), caller('src/y.ts', 'alpha')],
        factsByFile: { 'src/x.ts': { endpoints: ['GET /x'], crons: [] } },
      }),
    );
    expect(res.summary).toBe('1 symbol changed, 2 callers, 1 endpoint, 0 crons');
  });

  it('passes facade degraded+reason through', () => {
    const res = run(base({ degraded: true, reason: 'flag_off' }), { status: 'degraded', lastIndexedSha: '' });
    expect(res.degraded).toBe(true);
    expect(res.reason).toBe('flag_off');
    expect(res.summary).toContain('(index: flag_off)');
    expect(res.commit_sha).toBe('head456');
  });

  it('marks partial index as index_partial', () => {
    const res = run(base(), { status: 'partial', lastIndexedSha: 'idx123' });
    expect(res.degraded).toBe(true);
    expect(res.reason).toBe('index_partial');
  });

  it('uses index sha for commit_sha, falls back to head sha', () => {
    expect(run(base()).commit_sha).toBe('idx123');
    expect(run(base(), { status: 'full', lastIndexedSha: '' }).commit_sha).toBe('head456');
  });
});

describe('resolveDegraded', () => {
  it('prefers state.degradedReason, then failed status, then facade reason, then no_data', () => {
    const b = base({ degraded: true, reason: 'repo_too_large' });
    expect(resolveDegraded(b, { status: 'degraded', lastIndexedSha: '', degradedReason: 'flag_off' }).reason).toBe('flag_off');
    expect(resolveDegraded(b, { status: 'failed', lastIndexedSha: '' }).reason).toBe('index_failed');
    expect(resolveDegraded(b, { status: 'degraded', lastIndexedSha: '' }).reason).toBe('repo_too_large');
    expect(resolveDegraded(base({ degraded: true }), { status: 'degraded', lastIndexedSha: '' }).reason).toBe('no_data');
    expect(resolveDegraded(base(), state)).toEqual({ degraded: false, reason: null });
  });
});
