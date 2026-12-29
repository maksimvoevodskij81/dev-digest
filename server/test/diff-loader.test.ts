import { describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/platform/container.js';
import type { PullRow, ReviewRepository } from '../src/modules/reviews/repository.js';
import { loadDiff } from '../src/modules/reviews/diff-loader.js';

const PATCH = '@@ -1,1 +1,2 @@\n a\n+b';
const pull = { id: 'p1', number: 7, base: 'main', headSha: 'head' } as PullRow;
const repoRow = { owner: 'acme', name: 'app' } as Parameters<typeof loadDiff>[4];

const load = (github: () => Promise<unknown>, stored: string[]) => {
  const container = {
    git: { diff: vi.fn().mockRejectedValue(new Error('unknown revision')) },
    github,
  } as unknown as Container;
  const repo = { getPrFiles: async () => stored.map((path) => ({ path, patch: PATCH })) } as unknown as ReviewRepository;
  return loadDiff(container, repo, 'ws1', pull, repoRow);
};

describe('loadDiff without the commit in the clone', () => {
  it('takes the files from GitHub, so a PR nobody opened is reviewed and an old copy is not used', async () => {
    const getPullRequest = vi.fn().mockResolvedValue({ files: [{ path: 'new.cs', patch: PATCH }, { path: 'logo.png' }] });
    const diff = await load(async () => ({ getPullRequest }), ['old.cs']);
    // the file GitHub has now, and nothing for a file without text changes
    expect(diff.files.map((f) => f.path)).toEqual(['new.cs']);
    // the right pull request was asked for
    expect(getPullRequest).toHaveBeenCalledWith({ owner: 'acme', name: 'app' }, 7);
  });

  it('uses the stored files when GitHub cannot be reached', async () => {
    const diff = await load(async () => Promise.reject(new Error('no token')), ['stored.cs']);
    // offline review still works
    expect(diff.files.map((f) => f.path)).toEqual(['stored.cs']);
  });
});
