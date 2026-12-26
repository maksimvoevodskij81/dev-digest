import { describe, it, expect } from 'vitest';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';

const repo = { owner: 'o', name: 'r' };

function raw(id: number, type = 'User') {
  return {
    id,
    path: 'a.ts',
    line: 1,
    side: 'RIGHT',
    body: `c${id}`,
    user: { login: 'x', type },
    created_at: '2026-01-01T00:00:00Z',
    html_url: 'u',
  };
}

/** Octokit with a fake pulls.listReviewComments serving pages of the given sizes. */
function clientWith(pageSizes: number[], type = 'User') {
  const c = new OctokitGitHubClient('t');
  let calls = 0;
  const fake = {
    rest: {
      pulls: {
        listReviewComments: async ({ page }: { page?: number }) => {
          calls++;
          const p = page ?? 1;
          const size = pageSizes[p - 1] ?? 0;
          return { data: Array.from({ length: size }, (_, i) => raw(p * 1000 + i, type)) };
        },
      },
    },
  };
  (c as unknown as { octokit: unknown }).octokit = fake;
  return { c, calls: () => calls };
}

describe('OctokitGitHubClient.listAllReviewComments', () => {
  it('reads 3 pages (100, 100, 50) as 250 items, not truncated', async () => {
    const { c } = clientWith([100, 100, 50]);
    const r = await c.listAllReviewComments(repo, 1);
    // expected: all 250 comments, no truncation
    expect(r.comments).toHaveLength(250);
    expect(r.truncated).toBe(false);
  });

  it('caps 6 full pages at 500 items and reports truncated', async () => {
    const { c } = clientWith([100, 100, 100, 100, 100, 100]);
    const r = await c.listAllReviewComments(repo, 1);
    // expected: first 500 only, truncated flag set
    expect(r.comments).toHaveLength(500);
    expect(r.truncated).toBe(true);
  });

  it('exactly 500 comments is not truncated', async () => {
    const { c } = clientWith([100, 100, 100, 100, 100]);
    const r = await c.listAllReviewComments(repo, 1);
    // expected: nothing exists beyond the cap
    expect(r.comments).toHaveLength(500);
    expect(r.truncated).toBe(false);
  });

  it('maps user.type: Organization -> null, Bot -> Bot, User -> User', async () => {
    for (const [type, want] of [['Organization', null], ['Bot', 'Bot'], ['User', 'User']] as const) {
      const { c } = clientWith([1], type);
      const r = await c.listAllReviewComments(repo, 1);
      // expected: only User and Bot survive the mapping
      expect(r.comments[0]!.user_type).toBe(want);
    }
  });

  it('propagates a thrown error instead of returning []', async () => {
    const c = new OctokitGitHubClient('t');
    (c as unknown as { octokit: unknown }).octokit = {
      rest: {
        pulls: {
          listReviewComments: async () => {
            throw Object.assign(new Error('boom'), { status: 403 });
          },
        },
      },
    };
    // expected: the 403 is not swallowed
    await expect(c.listAllReviewComments(repo, 1)).rejects.toThrow('boom');
  });

  it('listReviewComments still returns a single page, mapped', async () => {
    const { c, calls } = clientWith([2]);
    const r = await c.listReviewComments(repo, 1);
    // expected: one request, two comments, user_type added
    expect(calls()).toBe(1);
    expect(r).toHaveLength(2);
    expect(r[0]!.user_type).toBe('User');
  });
});

describe('MockGitHubClient.listAllReviewComments', () => {
  it('counts calls, honours truncated/error options and never writes', async () => {
    const gh = new MockGitHubClient({ comments: [], truncated: true });
    const r = await gh.listAllReviewComments(repo, 1);
    // expected: empty list, truncated flag from options, one call, nothing created
    expect(r).toEqual({ comments: [], truncated: true });
    expect(gh.listCommentsCalls).toBe(1);
    expect(gh.createdComments).toEqual([]);

    const bad = new MockGitHubClient({ listCommentsError: new Error('down') });
    // expected: error surfaces
    await expect(bad.listAllReviewComments(repo, 1)).rejects.toThrow('down');
  });
});
