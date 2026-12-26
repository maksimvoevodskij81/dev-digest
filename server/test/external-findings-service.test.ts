import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrReviewComment } from '@devdigest/shared';
import { ExternalFindingsService } from '../src/modules/external-findings/service.js';
import type { ExternalFindingsRepository, StoredExternal } from '../src/modules/external-findings/repository.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { AppError, WorkConfigError } from '../src/platform/errors.js';
import type { Container } from '../src/platform/container.js';

const comment = (id: number, user: string, over: Partial<PrReviewComment> = {}): PrReviewComment => ({
  id,
  path: 'src/a.ts',
  line: 3,
  original_line: 3,
  side: 'RIGHT',
  body: `finding ${id}\nmore text`,
  user,
  created_at: '2026-12-20T00:00:00Z',
  html_url: `https://github.com/acme/r/pull/1#discussion_r${id}`,
  in_reply_to_id: null,
  is_outdated: false,
  user_type: 'Bot',
  ...over,
});

/** Fake db: only `transaction` is used by the service. */
const db = { transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn({}) };

/** In-memory stand-in for the repository: same methods the service calls. */
function fakeRepo(prAuthor = 'dev1') {
  const reviews = new Map<string, string>(); // source -> reviewId
  const findings: StoredExternal[] = [];
  const states: Record<string, unknown>[] = [];
  const stored: Record<string, unknown> = {}; // merged state row, like the upsert
  const repo = {
    getPullWithRepo: async (_ws: string, prId: string) =>
      prId === 'missing'
        ? undefined
        : { pr: { id: prId, number: 1, author: prAuthor }, repo: { owner: 'acme', name: 'r' } },
    getSources: async (): Promise<{ login: string; source: string }[] | null> => [
      { login: 'Copilot', source: 'copilot' },
      { login: 'aikido-pr-checks[bot]', source: 'aikido' },
    ],
    lockImport: async () => undefined,
    findExternalFindings: async () => findings.map((f) => ({ ...f })),
    upsertReview: async (_tx: unknown, _ws: string, _pr: string, source: string) => {
      if (!reviews.has(source)) reviews.set(source, `rev-${source}`);
      return reviews.get(source)!;
    },
    applyPlan: async (
      _tx: unknown,
      reviewId: string,
      source: string,
      plan: { inserts: { externalId: number; title: string; rationale: string; bodyHash: string }[]; updates: { id: string; patch: object }[]; flagDeleted: string[] },
    ) => {
      for (const i of plan.inserts)
        findings.push({
          id: `f-${i.externalId}`, externalId: i.externalId, title: i.title, rationale: i.rationale,
          file: 'src/a.ts', startLine: 3, endLine: 3, htmlUrl: `https://github.com/acme/r/pull/1#discussion_r${i.externalId}`,
          edited: false, outdated: false, deletedOnGithub: false, bodyCut: false, bodyHash: i.bodyHash, reviewId, source,
        });
      for (const u of plan.updates) Object.assign(findings.find((f) => f.id === u.id)!, u.patch);
      for (const id of plan.flagDeleted) findings.find((f) => f.id === id)!.deletedOnGithub = true;
    },
    saveState: async (_ws: string, _pr: string, s: Record<string, unknown>) => {
      states.push(s);
      for (const [k, v] of Object.entries(s)) if (v !== undefined) stored[k] = v;
    },
    getState: async () => (Object.keys(stored).length ? stored : undefined),
    listStates: async () => [],
  };
  return { repo: repo as unknown as ExternalFindingsRepository, reviews, findings, states, stored };
}

function setup(gh: MockGitHubClient, prAuthor?: string) {
  const f = fakeRepo(prAuthor);
    const container = { github: async () => gh, db } as unknown as Container;
  return { ...f, service: new ExternalFindingsService(container, f.repo) };
}

describe('ExternalFindingsService.importForPr', () => {
  const comments = [
    comment(1, 'Copilot'),
    comment(2, 'aikido-pr-checks[bot]'),
    comment(3, 'colleague', { user_type: 'User' }),
    comment(4, 'colleague', { user_type: 'User', in_reply_to_id: 3 }), // reply
    comment(5, 'weird-bot[bot]'), // unknown bot
    comment(6, 'dev1', { user_type: 'User' }), // PR author
  ];

  it('imports per source, skips replies, PR author and unknown bots', async () => {
    const gh = new MockGitHubClient({ comments });
    const { service, reviews, findings } = setup(gh);
    const r = await service.importForPr('ws', 'pr1');
    // expected: copilot, aikido and human comments become findings; reply, author, unknown bot do not
    expect(r).toMatchObject({ imported: 3, updated: 0, unchanged: 0, flagged_deleted: 0, truncated: false });
    expect(r.skipped_by_author).toEqual([{ author: 'weird-bot[bot]', count: 1 }]);
    expect([...reviews.keys()].sort()).toEqual(['aikido', 'copilot', 'human']);
    expect(findings.map((f) => f.source).sort()).toEqual(['aikido', 'copilot', 'human']);
  });

  it('a second import writes nothing (NF-11)', async () => {
    const gh = new MockGitHubClient({ comments });
    const { service } = setup(gh);
    await service.importForPr('ws', 'pr1');
    const r = await service.importForPr('ws', 'pr1');
    // expected: nothing new, nothing changed
    expect(r).toMatchObject({ imported: 0, updated: 0, unchanged: 3 });
  });

  it('a PR without comments creates no review (AC-65)', async () => {
    const { service, reviews, findings } = setup(new MockGitHubClient({ comments: [] }));
    const r = await service.importForPr('ws', 'pr1');
    expect(r).toMatchObject({ imported: 0, updated: 0, unchanged: 0 });
    expect(reviews.size).toBe(0);
    expect(findings).toHaveLength(0);
  });

  it('a bot-authored PR does not skip the bot comments (ruling AC-55a)', async () => {
    const gh = new MockGitHubClient({ comments: [comment(1, 'Copilot')] });
    const { service } = setup(gh, 'Copilot');
    // expected: imported although the PR author is the same login
    expect((await service.importForPr('ws', 'pr1')).imported).toBe(1);
  });

  it('flags a deleted comment only on a full fetch', async () => {
    const full = new MockGitHubClient({ comments: [comment(1, 'Copilot'), comment(2, 'Copilot')] });
    const a = setup(full);
    await a.service.importForPr('ws', 'pr1');
    // expected: comment 2 gone and the fetch was complete -> flagged
    const gone = new MockGitHubClient({ comments: [comment(1, 'Copilot')] });
    const s2 = new ExternalFindingsService({ github: async () => gone, db } as unknown as Container, a.repo);
    expect((await s2.importForPr('ws', 'pr1')).flagged_deleted).toBe(1);

    const b = setup(new MockGitHubClient({ comments: [comment(1, 'Copilot'), comment(2, 'Copilot')] }));
    await b.service.importForPr('ws', 'pr1');
    const trunc = new MockGitHubClient({ comments: [comment(1, 'Copilot')], truncated: true });
    const s3 = new ExternalFindingsService({ github: async () => trunc, db } as unknown as Container, b.repo);
    // expected: truncated fetch -> no deleted flag
    expect((await s3.importForPr('ws', 'pr1')).flagged_deleted).toBe(0);
  });

  it('GitHub failure -> EXTERNAL_IMPORT_UNAVAILABLE (502), data untouched, error stored without token', async () => {
    const gh = new MockGitHubClient({ listCommentsError: new Error('boom token=ghp_abcdefghijklmnop1234') });
    const { service, findings, reviews, states } = setup(gh);
    const err = (await service.importForPr('ws', 'pr1').catch((e) => e)) as AppError;
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('EXTERNAL_IMPORT_UNAVAILABLE');
    expect(err.statusCode).toBe(502);
    expect(findings).toHaveLength(0);
    expect(reviews.size).toBe(0);
    // expected: the stored error carries no token
    expect(JSON.stringify(states)).not.toContain('ghp_abcdefghijklmnop1234');
    expect((states.at(-1) as { lastError: string }).lastError).toContain('boom');
  });

  it('WorkConfigError is rethrown unchanged (AC-57)', async () => {
    const f = fakeRepo();
    const container = {
      github: async () => {
        throw new WorkConfigError('GITHUB_TOKEN_WORK');
      },
    } as unknown as Container;
    const err = (await new ExternalFindingsService(container, f.repo).importForPr('ws', 'pr1').catch((e) => e)) as WorkConfigError;
    expect(err).toBeInstanceOf(WorkConfigError);
    expect(err.details).toEqual({ secret: 'GITHUB_TOKEN_WORK' });
  });

  it('is read only: one list call, no created comments (AC-56)', async () => {
    const gh = new MockGitHubClient({ comments });
    const { service } = setup(gh);
    await service.importForPr('ws', 'pr1');
    expect(gh.listCommentsCalls).toBe(1);
    expect(gh.createdComments).toHaveLength(0);
    expect(gh.posted).toHaveLength(0);
  });

  it('unknown PR -> not found', async () => {
    const { service } = setup(new MockGitHubClient());
    await expect(service.importForPr('ws', 'missing')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('ExternalFindingsService.importForPoll', () => {
  it('never throws and counts failed PRs', async () => {
    const f = fakeRepo();
    let n = 0;
    const gh = new MockGitHubClient({ comments: [comment(1, 'Copilot')] });
    const container = {
      github: async () => {
        if (++n === 2) throw new Error('down');
        return gh;
      },
      db,
    } as unknown as Container;
    const service = new ExternalFindingsService(container, f.repo);
    const r = await service.importForPoll('ws', { owner: 'acme', name: 'r' }, [
      { id: 'a', status: 'open' },
      { id: 'b', status: 'open' },
    ]);
    // expected: one imported finding, one failed PR, no throw
    expect(r.comments_failed).toBe(1);
    expect(r.comments_imported).toBe(1);
  });
});

describe('ExternalFindingsService poll: rate limit and limit', () => {
  it('stops after the first rate-limit error', async () => {
    const f = fakeRepo();
    const err = Object.assign(new Error('API rate limit exceeded'), { status: 403 });
    const gh = new MockGitHubClient({ listCommentsError: err });
    const service = new ExternalFindingsService({ github: async () => gh, db } as unknown as Container, f.repo);
    const prs = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, status: 'open' }));
    const r = await service.importForPoll('ws', { owner: 'acme', name: 'r' }, prs);
    // expected: only the PRs already in flight (concurrency 4) were tried, not all 12
    expect(gh.listCommentsCalls).toBeLessThan(12);
    expect(gh.listCommentsCalls).toBeLessThanOrEqual(4);
    expect(r.comments_failed).toBe(gh.listCommentsCalls);
  });

  it('a poll reads with the full limit (500), like a manual import', async () => {
    const many = Array.from({ length: 150 }, (_, i) => comment(i + 1, 'Copilot'));
    const gh = new MockGitHubClient({ comments: many });
    const a = setup(gh);
    await a.service.importForPoll('ws', { owner: 'acme', name: 'r' }, [{ id: 'a', status: 'open' }]);
    // expected: all 150 stored, limit 500 passed to the adapter
    expect(a.findings).toHaveLength(150);
    expect(gh.listCommentsOpts[0]!.limit).toBe(500);
  });

  it('a poll import does not retry on 429; a manual import keeps the default retry', async () => {
    const gh = new MockGitHubClient({ comments: [comment(1, 'Copilot')] });
    const a = setup(gh);
    await a.service.importForPoll('ws', { owner: 'acme', name: 'r' }, [{ id: 'a', status: 'open' }]);
    await a.service.importForPr('ws', 'pr1');
    const poll = gh.listCommentsOpts[0]!.isRetryable!;
    // expected: 429 not retried, 5xx still retried in poll mode; manual call passes no override
    expect(poll({ status: 429 })).toBe(false);
    expect(poll({ status: 502 })).toBe(true);
    expect(gh.listCommentsOpts[1]!.isRetryable).toBeUndefined();
  });

  it('claims lastAttemptAt before the GitHub read', async () => {
    const f = fakeRepo();
    let statesAtRead = -1;
    const gh = new MockGitHubClient({ comments: [comment(1, 'Copilot')] });
    const orig = gh.listAllReviewComments.bind(gh);
    gh.listAllReviewComments = async (...args) => {
      statesAtRead = f.states.length;
      return orig(...args);
    };
    const service = new ExternalFindingsService({ github: async () => gh, db } as unknown as Container, f.repo);
    await service.importForPr('ws', 'pr1');
    // expected: one state write (the claim, attempt only) existed when GitHub was read
    expect(statesAtRead).toBe(1);
    expect(f.states[0]).toEqual({ lastAttemptAt: expect.any(Date) });
  });
});

describe('ExternalFindingsService: truncated read and stale snapshot', () => {
  it('a truncated read keeps last_success_at of an earlier full read but reports its own result', async () => {
    const f = fakeRepo();
    const full = new MockGitHubClient({ comments: [comment(1, 'Copilot')] });
    await new ExternalFindingsService({ github: async () => full, db } as unknown as Container, f.repo).importForPr('ws', 'pr1');
    const before = { success: f.stored.lastSuccessAt, result: f.stored.lastResult };
    const cut = new MockGitHubClient({ comments: [comment(1, 'Copilot'), comment(2, 'Copilot')], truncated: true });
    const r = await new ExternalFindingsService({ github: async () => cut, db } as unknown as Container, f.repo).importForPr('ws', 'pr1');
    // expected: the success time stays that of the full read; the status shows the truncated result, no error
    expect(r.truncated).toBe(true);
    expect(f.stored.lastSuccessAt).toBe(before.success);
    expect(f.stored.lastResult).not.toBe(before.result);
    expect((f.stored.lastResult as { truncated: boolean }).truncated).toBe(true);
    expect(f.stored.lastError).toBeNull();
    expect(f.stored.lastAttemptAt).toBeInstanceOf(Date);
  });

  it('a truncated first read sets no last_success_at', async () => {
    const f = fakeRepo();
    const cut = new MockGitHubClient({ comments: [comment(1, 'Copilot')], truncated: true });
    await new ExternalFindingsService({ github: async () => cut, db } as unknown as Container, f.repo).importForPr('ws', 'pr1');
    expect(f.stored.lastSuccessAt).toBeUndefined();
  });

  it('an older snapshot does not overwrite a newer one (two interleaved imports)', async () => {
    const f = fakeRepo();
    let tick = 0;
    const now = () => new Date(Date.UTC(2026, 11, 20, 0, 0, tick++));
    const gate = { release: () => {} };
    const gateP = new Promise<void>((res) => (gate.release = res));
    const oldGh = new MockGitHubClient({ comments: [comment(1, 'Copilot', { body: 'old text' })] });
    const slow = oldGh.listAllReviewComments.bind(oldGh);
    oldGh.listAllReviewComments = async (...a) => {
      const r = await slow(...a); // snapshot taken now ...
      await gateP; // ... but applied late
      return r;
    };
    const newGh = new MockGitHubClient({ comments: [comment(1, 'Copilot', { body: 'new text' })] });
    const mk = (gh: MockGitHubClient) => new ExternalFindingsService({ github: async () => gh, db } as unknown as Container, f.repo, now);
    const first = mk(oldGh).importForPr('ws', 'pr1'); // attempt starts first
    await new Promise((r) => setTimeout(r, 0));
    await mk(newGh).importForPr('ws', 'pr1'); // newer read applies first
    gate.release();
    await first;
    // expected: the late, older snapshot was skipped; the newer text stays
    expect(f.findings).toHaveLength(1);
    expect(f.findings[0]!.rationale).toBe('new text');
  });

  it('a later-started import is not skipped when an earlier-started one finishes first', async () => {
    const f = fakeRepo();
    let tick = 0;
    const now = () => new Date(Date.UTC(2026, 11, 20, 0, 0, tick++));
    const gate = { release: () => {} };
    const gateP = new Promise<void>((res) => (gate.release = res));
    const oldGh = new MockGitHubClient({ comments: [comment(1, 'Copilot', { body: 'old text' })] });
    const newGh = new MockGitHubClient({ comments: [comment(1, 'Copilot', { body: 'new text' })] });
    const slow = newGh.listAllReviewComments.bind(newGh);
    newGh.listAllReviewComments = async (...a) => {
      const r = await slow(...a);
      await gateP; // the later read waits until the earlier one has applied
      return r;
    };
    const mk = (gh: MockGitHubClient) => new ExternalFindingsService({ github: async () => gh, db } as unknown as Container, f.repo, now);
    const pollRead = mk(oldGh); // starts first (e.g. a poll)
    const p1 = pollRead.importForPr('ws', 'pr1');
    const p2 = mk(newGh).importForPr('ws', 'pr1'); // starts later (e.g. the Import button)
    await p1; // the earlier-started read applies first
    gate.release();
    await p2;
    // expected: the later-started read is applied, not skipped; the newest text wins
    expect(f.findings).toHaveLength(1);
    expect(f.findings[0]!.rationale).toBe('new text');
  });
});

describe('ExternalFindingsService: skipped comments are not deleted', () => {
  it('a comment that becomes a reply/skipped keeps its finding unflagged', async () => {
    const a = setup(new MockGitHubClient({ comments: [comment(1, 'Copilot'), comment(2, 'Copilot')] }));
    await a.service.importForPr('ws', 'pr1');
    const later = new MockGitHubClient({ comments: [comment(1, 'Copilot'), comment(2, 'weird-bot[bot]')] });
    const s2 = new ExternalFindingsService({ github: async () => later, db } as unknown as Container, a.repo);
    const r = await s2.importForPr('ws', 'pr1');
    // expected: comment 2 is skipped now (unknown bot) but still on GitHub -> not flagged deleted
    expect(r.flagged_deleted).toBe(0);
    expect(a.findings.find((f) => f.externalId === 2)!.deletedOnGithub).toBe(false);
  });
});

describe('module is read only (AC-56, AC-58)', () => {
  it('imports no model and no GitHub write call', () => {
    const dir = join(__dirname, '../src/modules/external-findings');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const src = readFileSync(join(dir, file), 'utf8');
      // expected: no model access, no comment/review write
      expect(src, file).not.toMatch(/\.llm\(|createReviewComment|postReview|adapters\//);
    }
  });
});

describe('ExternalFindingsService.getDiscussion', () => {
  it('returns the live discussion, 404 for a foreign PR and a masked 502 when GitHub fails', async () => {
    // expected: an empty but complete discussion of the PR
    expect(await setup(new MockGitHubClient()).service.getDiscussion('ws', 'pr1')).toMatchObject({ complete: true, loaded: 0 });
    // expected: a PR of another workspace is not found
    await expect(setup(new MockGitHubClient()).service.getDiscussion('ws', 'missing')).rejects.toMatchObject({ statusCode: 404 });
    const token = `ghp_${'a'.repeat(36)}`;
    const { service } = setup(new MockGitHubClient({ discussion: new Error(`bad credentials ${token}`) }));
    const err = await service.getDiscussion('ws', 'pr1').catch((e: AppError) => e);
    // expected: an error (not an empty list), without the token in its text
    expect(err).toMatchObject({ code: 'EXTERNAL_IMPORT_UNAVAILABLE', statusCode: 502 });
    expect((err as AppError).message).not.toContain(token);
  });
});
