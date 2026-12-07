import { describe, it, expect, vi } from 'vitest';
import { SmartDiffService } from '../src/modules/smart-diff/service.js';
import { NotFoundError } from '../src/platform/errors.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';

const FILES = [
  { path: 'src/a.ts', additions: 1, deletions: 1 },
  { path: 'a.test.ts', additions: 2, deletions: 0 },
];
const rev = (id: string, agentId: string, at: string, lines: number[]) => ({
  review: { id, agentId, kind: 'review', createdAt: new Date(at) },
  findings: lines.map((startLine) => ({ file: 'src/a.ts', startLine })),
});

function setup(opts: { pull?: { id: string } | null; rows?: unknown[] } = {}) {
  const repo = {
    getPull: vi.fn(async () => (opts.pull === undefined ? { id: 'pr-1' } : opts.pull)),
    getPrFiles: vi.fn(async () => FILES),
    reviewsForPull: vi.fn(async () => opts.rows ?? []),
  } as unknown as ReviewRepository;
  const llm = vi.fn();
  const github = vi.fn();
  const container = { llm, github, git: {} } as unknown as Container;
  return { service: new SmartDiffService(container, repo), repo, llm, github };
}

describe('SmartDiffService', () => {
  it('groups files with empty finding_lines when there are no reviews, without any llm/github call', async () => {
    const t = setup();
    const out = await t.service.get('ws', 'pr-1');
    // Protects R5: the diff tab works before any review ran.
    expect(out.groups.find((g) => g.role === 'core')!.files[0]).toMatchObject({
      path: 'src/a.ts',
      finding_lines: [],
    });
    expect(out.groups.find((g) => g.role === 'tests')!.files.map((f) => f.path)).toEqual(['a.test.ts']);
    // Protects cost/offline guarantee: deterministic path never touches LLM or GitHub.
    expect(t.llm).not.toHaveBeenCalled();
    expect(t.github).not.toHaveBeenCalled();
  });

  it('uses only the latest review per agent', async () => {
    const t = setup({
      rows: [
        rev('a1', 'A', '2026-01-01T00:00:00Z', [1]),
        rev('a2', 'A', '2026-01-02T00:00:00Z', [2]),
        rev('b1', 'B', '2026-01-01T00:00:00Z', [3]),
        rev('b2', 'B', '2026-01-02T00:00:00Z', [4]),
      ],
    });
    const out = await t.service.get('ws', 'pr-1');
    // Protects: stale reviews (lines 1 and 3) must not appear.
    expect(out.groups.find((g) => g.role === 'core')!.files[0]!.finding_lines).toEqual([2, 4]);
    expect(t.llm).not.toHaveBeenCalled();
  });

  it('throws NotFoundError for an unknown PR', async () => {
    const t = setup({ pull: null });
    // Protects the 404 mapping for missing/foreign-workspace PRs.
    await expect(t.service.get('ws', 'nope')).rejects.toBeInstanceOf(NotFoundError);
  });
});
