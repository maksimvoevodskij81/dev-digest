import { describe, it, expect } from 'vitest';
import { BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';

const sample = {
  changed_symbols: [{ name: 'rowsToSettings', file: 'server/src/modules/settings/helpers.ts', kind: 'function' }],
  downstream: [
    {
      symbol: 'rowsToSettings',
      callers: [{ name: 'rowsToSettings', file: 'server/src/modules/settings/routes.ts', line: 12 }],
      endpoints_affected: ['GET /settings'],
      crons_affected: [],
    },
  ],
  summary: '1 symbols changed, 1 callers, 1 endpoints, 0 crons',
  stats: { symbols: 1, callers: 1, endpoints: 1, crons: 0 },
  degraded: false,
  reason: null,
  repo_id: 'r1',
  repo_full_name: 'o/r',
  commit_sha: 'abc123',
  max_callers_per_symbol: 20,
};

describe('BlastRadiusResponse contract', () => {
  it('accepts a full sample', () => {
    expect(BlastRadiusResponse.parse(sample)).toEqual(sample);
  });

  it('accepts a degraded sample with a known reason', () => {
    expect(BlastRadiusResponse.safeParse({ ...sample, degraded: true, reason: 'index_partial' }).success).toBe(true);
  });

  it('rejects an unknown reason', () => {
    // Protects the closed reason set the UI maps to messages.
    expect(BlastRadiusResponse.safeParse({ ...sample, reason: 'bogus' }).success).toBe(false);
  });

  it('rejects a sample without stats', () => {
    const { stats: _stats, ...rest } = sample;
    expect(BlastRadiusResponse.safeParse(rest).success).toBe(false);
  });
});
