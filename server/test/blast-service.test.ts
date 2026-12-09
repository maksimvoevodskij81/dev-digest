import { describe, it, expect, vi } from 'vitest';
import { BlastService } from '../src/modules/blast/service.js';
import { NotFoundError } from '../src/platform/errors.js';
import { BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { BlastResult, IndexState } from '../src/modules/repo-intel/types.js';

const BLAST: BlastResult = {
  changedSymbols: [{ name: 'foo', file: 'src/a.ts', kind: 'function' }],
  callers: [{ file: 'src/b.ts', symbol: 'handler', line: 7, viaSymbol: 'foo', rank: 1 }],
  impactedEndpoints: [],
  degraded: false,
};
const STATE = { repoId: 'r1', status: 'full', lastIndexedSha: 'abc123', degradedReason: null } as unknown as IndexState;

function setup(opts: { pull?: unknown; blast?: BlastResult; state?: IndexState } = {}) {
  const repo = {
    getPull: vi.fn(async () =>
      opts.pull === undefined ? { id: 'pr-1', repoId: 'r1', headSha: 'head1' } : opts.pull,
    ),
    getPrFiles: vi.fn(async () => [{ path: 'src/a.ts' }, { path: 'src/c.ts' }]),
    getRepo: vi.fn(async () => ({ id: 'r1', fullName: 'o/r' })),
  } as unknown as ReviewRepository;
  const repoIntel = {
    getBlastRadius: vi.fn(async () => opts.blast ?? BLAST),
    getIndexState: vi.fn(async () => opts.state ?? STATE),
  };
  const llm = vi.fn();
  const github = vi.fn();
  const container = { llm, github, git: {}, repoIntel } as unknown as Container;
  return { service: new BlastService(container, repo), repoIntel, llm, github };
}

describe('BlastService', () => {
  it('throws NotFoundError for an unknown PR', async () => {
    const t = setup({ pull: null });
    // Protects the 404 mapping for missing/foreign-workspace PRs.
    await expect(t.service.get('ws', 'nope')).rejects.toBeInstanceOf(NotFoundError);
    expect(t.repoIntel.getBlastRadius).not.toHaveBeenCalled();
  });

  it('calls getBlastRadius exactly once with the PR file paths', async () => {
    const t = setup();
    const out = await t.service.get('ws', 'pr-1');
    // Protects R10: one facade call, with the diff paths.
    expect(t.repoIntel.getBlastRadius).toHaveBeenCalledTimes(1);
    expect(t.repoIntel.getBlastRadius).toHaveBeenCalledWith('r1', ['src/a.ts', 'src/c.ts']);
    expect(out.repo_full_name).toBe('o/r');
    expect(out.commit_sha).toBe('abc123');
    expect(() => BlastRadiusResponse.parse(out)).not.toThrow();
  });

  it('never calls llm or github', async () => {
    const t = setup();
    await t.service.get('ws', 'pr-1');
    expect(t.llm).not.toHaveBeenCalled();
    expect(t.github).not.toHaveBeenCalled();
  });

  it('logs the index read with status and sha', async () => {
    const t = setup();
    const info = vi.fn();
    await t.service.get('ws', 'pr-1', { info });
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({
        prId: 'pr-1',
        repoId: 'r1',
        files: 2,
        indexStatus: 'full',
        indexedSha: 'abc123',
        degraded: false,
        reason: null,
        callers: 1,
      }),
      'blast: read persisted index (no parse, no LLM)',
    );
  });

  it('returns a degraded response when the facade is degraded', async () => {
    const t = setup({
      blast: { changedSymbols: [], callers: [], impactedEndpoints: [], degraded: true, reason: 'no_data' },
      state: { repoId: 'r1', status: 'degraded', lastIndexedSha: null, degradedReason: null } as unknown as IndexState,
    });
    const info = vi.fn();
    const out = await t.service.get('ws', 'pr-1', { info });
    // the log must not claim an index read when there is no usable index
    expect(info).toHaveBeenCalledWith(expect.anything(), 'blast: no usable index, facade fallback (no LLM)');
    expect(out.degraded).toBe(true);
    expect(out.reason).toBe('no_data');
    expect(out.commit_sha).toBe('head1');
  });
});
