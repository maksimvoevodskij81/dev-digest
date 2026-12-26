import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import type { PrReviewComment } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const comment = (id: number, user: string, over: Partial<PrReviewComment> = {}): PrReviewComment => ({
  id, path: 'src/a.ts', line: 4, original_line: 4, side: 'RIGHT', body: `issue ${id}\ndetails`, user,
  created_at: '2026-12-20T00:00:00Z', html_url: `https://github.com/acme/ext/pull/7#discussion_r${id}`,
  in_reply_to_id: null, is_outdated: false, user_type: 'Bot', ...over,
});

d('external findings import route (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;
  let workPrId: string;
  let otherPrId: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces);
    const workspaceId = ws!.id;
    const mkPr = async (wsId: string, owner: string, number: number) => {
      const [repo] = await db.insert(t.repos).values({ workspaceId: wsId, owner, name: `r${number}`, fullName: `${owner}/r${number}` }).returning();
      const [pr] = await db.insert(t.pullRequests).values({
        workspaceId: wsId, repoId: repo!.id, number, title: 'x', author: 'dev1', branch: 'f', base: 'main',
        headSha: 'abc', additions: 1, deletions: 0, filesCount: 1, status: 'needs_review',
      }).returning();
      return pr!.id;
    };
    prId = await mkPr(workspaceId, 'acme', 7);
    workPrId = await mkPr(workspaceId, 'workco', 8);
    const [ws2] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    otherPrId = await mkPr(ws2!.id, 'acme', 9);
    await db.insert(t.settings).values({ workspaceId, key: 'work_owners', value: ['workco'] });
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const counts = async () => ({
    reviews: (await pg.handle.db.select().from(t.reviews)).length,
    findings: (await pg.handle.db.select().from(t.findings)).length,
  });

  function app(gh?: MockGitHubClient, secrets = new MockSecretsProvider()) {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { secrets, embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }), ...(gh ? { github: gh } : {}) },
    });
  }

  it('imports once, second call changes nothing, status is stored', async () => {
    const gh = new MockGitHubClient({
      comments: [comment(1, 'Copilot'), comment(2, 'aikido-pr-checks[bot]'), comment(3, 'colleague', { user_type: 'User' }), comment(4, 'colleague', { user_type: 'User', in_reply_to_id: 3 })],
    });
    const a = await app(gh);
    const first = await a.inject({ method: 'POST', url: `/pulls/${prId}/comments/import` });
    // Three roots imported, the reply skipped.
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ imported: 3, updated: 0, truncated: false });
    const second = await a.inject({ method: 'POST', url: `/pulls/${prId}/comments/import` });
    // Same comments again: nothing imported, nothing updated (NF-11).
    expect(second.json()).toMatchObject({ imported: 0, updated: 0, unchanged: 3 });
    const sources = (await pg.handle.db.select().from(t.reviews).where(eq(t.reviews.prId, prId))).map((r) => r.source).sort();
    expect(sources).toEqual(['aikido', 'copilot', 'human']);
    const status = (await a.inject({ method: 'GET', url: `/pulls/${prId}/comments/import-status` })).json();
    expect(status.last_error).toBeNull();
    expect(status.last_success_at).not.toBeNull();
    expect(status.last_result).toMatchObject({ imported: 0 });
    // Read only: one list call per import, nothing written to GitHub (AC-56).
    expect(gh.listCommentsCalls).toBe(2);
    expect(gh.createdComments).toHaveLength(0);
    expect(gh.posted).toHaveLength(0);
    await a.close();
  });

  it('a PR with no comments gets no review row', async () => {
    const a = await app(new MockGitHubClient({ comments: [] }));
    const before = await counts();
    const res = await a.inject({ method: 'POST', url: `/pulls/${workPrId}/comments/import` });
    expect(res.json()).toMatchObject({ imported: 0, updated: 0 });
    // Zero eligible comments: counts stay the same.
    expect(await counts()).toEqual(before);
    await a.close();
  });

  it('GitHub error -> 502 EXTERNAL_IMPORT_UNAVAILABLE, rows untouched, error stored', async () => {
    const a = await app(new MockGitHubClient({ listCommentsError: new Error('rate limited') }));
    const before = await counts();
    const res = await a.inject({ method: 'POST', url: `/pulls/${prId}/comments/import` });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('EXTERNAL_IMPORT_UNAVAILABLE');
    // Nothing changed in the stored findings, and no deleted flag appeared.
    expect(await counts()).toEqual(before);
    expect((await pg.handle.db.select().from(t.findings)).some((f) => f.deletedOnGithub)).toBe(false);
    const status = (await a.inject({ method: 'GET', url: `/pulls/${prId}/comments/import-status` })).json();
    expect(status.last_error).toContain('rate limited');
    // The earlier success time is kept.
    expect(status.last_success_at).not.toBeNull();
    await a.close();
  });

  it('work owner without GITHUB_TOKEN_WORK -> config_error naming the secret', async () => {
    const a = await app(undefined, new MockSecretsProvider({ GITHUB_TOKEN: 'personal-token' }));
    const res = await a.inject({ method: 'POST', url: `/pulls/${workPrId}/comments/import` });
    // No personal fallback for a work owner (AC-57).
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe('config_error');
    expect(res.json().error.details.secret).toBe('GITHUB_TOKEN_WORK');
    await a.close();
  });

  it('another workspace PR and unknown PR -> 404', async () => {
    const a = await app(new MockGitHubClient());
    for (const id of [otherPrId, '00000000-0000-0000-0000-000000000000']) {
      // A foreign PR must look like a missing one.
      expect((await a.inject({ method: 'POST', url: `/pulls/${id}/comments/import` })).statusCode).toBe(404);
      expect((await a.inject({ method: 'GET', url: `/pulls/${id}/comments/import-status` })).statusCode).toBe(404);
    }
    await a.close();
  });
});
