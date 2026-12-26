import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('external findings reads (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let prId: string;
  let findingId: string;
  let otherFindingId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const db = pg.handle.db;
    const [ws] = await db.select().from(t.workspaces);
    workspaceId = ws!.id;

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'ext', fullName: 'acme/ext' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 7,
        title: 'ext',
        author: 'someone',
        branch: 'f',
        base: 'main',
        headSha: 'abc',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    prId = pr!.id;

    // One agent review with a score, then a NEWER external review with no score.
    await db.insert(t.reviews).values({
      workspaceId,
      prId,
      kind: 'review',
      score: 77,
      createdAt: new Date('2026-12-20T09:00:00.000Z'),
    });
    const [ext] = await db
      .insert(t.reviews)
      .values({
        workspaceId,
        prId,
        kind: 'review',
        source: 'copilot',
        createdAt: new Date('2026-12-20T10:00:00.000Z'),
      })
      .returning();
    const [f] = await db
      .insert(t.findings)
      .values({
        reviewId: ext!.id,
        file: 'src/a.ts',
        startLine: 1,
        endLine: 1,
        severity: 'WARNING',
        category: 'bug',
        title: 'Copilot says',
        rationale: 'because',
        confidence: 0.5,
        source: 'copilot',
        externalId: 9001,
        htmlUrl: 'https://github.com/acme/ext/pull/7#discussion_r9001',
        author: 'Copilot',
      })
      .returning();
    findingId = f!.id;

    // A finding that belongs to another workspace.
    const [ws2] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [repo2] = await db
      .insert(t.repos)
      .values({ workspaceId: ws2!.id, owner: 'o', name: 'x', fullName: 'o/x' })
      .returning();
    const [pr2] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws2!.id,
        repoId: repo2!.id,
        number: 1,
        title: 'x',
        author: 'y',
        branch: 'f',
        base: 'main',
        headSha: 'def',
        additions: 0,
        deletions: 0,
        filesCount: 0,
        status: 'needs_review',
      })
      .returning();
    const [rv2] = await db
      .insert(t.reviews)
      .values({ workspaceId: ws2!.id, prId: pr2!.id, kind: 'review', source: 'copilot' })
      .returning();
    const [f2] = await db
      .insert(t.findings)
      .values({
        reviewId: rv2!.id,
        file: 'a',
        startLine: 1,
        endLine: 1,
        severity: 'INFO',
        category: 'bug',
        title: 'x',
        rationale: 'x',
        confidence: 0.5,
        source: 'copilot',
        externalId: 1,
      })
      .returning();
    otherFindingId = f2!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function app() {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { secrets: new MockSecretsProvider(), embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }) },
    });
  }

  it('GET /pulls/:id/reviews returns the external fields', async () => {
    const a = await app();
    const res = await a.inject({ method: 'GET', url: `/pulls/${prId}/reviews` });
    expect(res.statusCode).toBe(200);
    const reviews = res.json() as any[];
    const ext = reviews.find((r) => r.source === 'copilot');
    // The external review keeps its source and its finding carries link, author and flags.
    expect(ext.findings[0]).toMatchObject({
      source: 'copilot',
      external_id: 9001,
      html_url: 'https://github.com/acme/ext/pull/7#discussion_r9001',
      author: 'Copilot',
      flags: { edited: false, outdated: false, deleted_on_github: false, body_cut: false },
    });
    // The agent review reports devdigest.
    expect(reviews.some((r) => r.source === 'devdigest')).toBe(true);
    await a.close();
  });

  it('accept then dismiss keeps one row and swaps the timestamps', async () => {
    const a = await app();
    const acc = (await a.inject({ method: 'POST', url: `/findings/${findingId}/accept` })).json();
    // Accept sets accepted_at and the response keeps the { finding } envelope.
    expect(acc.finding.accepted_at).not.toBeNull();
    expect(acc.finding.source).toBe('copilot');
    const dis = (await a.inject({ method: 'POST', url: `/findings/${findingId}/dismiss` })).json();
    // Dismiss clears accepted_at.
    expect(dis.finding.dismissed_at).not.toBeNull();
    expect(dis.finding.accepted_at).toBeNull();
    const rows = await pg.handle.db.select().from(t.findings).where(eq(t.findings.externalId, 9001));
    // Still one row for that external comment.
    expect(rows).toHaveLength(1);
    await a.close();
  });

  it('unknown and other-workspace finding -> 404', async () => {
    const a = await app();
    for (const id of ['00000000-0000-0000-0000-000000000000', otherFindingId]) {
      const res = await a.inject({ method: 'POST', url: `/findings/${id}/accept` });
      // The foreign finding must look the same as a missing one.
      expect(res.statusCode).toBe(404);
    }
    await a.close();
  });

  it('PR list score ignores the newer external review', async () => {
    const a = await app();
    const [pr] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, prId));
    const res = await a.inject({ method: 'GET', url: `/repos/${pr!.repoId}/pulls` });
    expect(res.statusCode).toBe(200);
    const rows = res.json() as any[];
    // Score stays 77 although a newer review (score null) exists.
    expect(rows.find((r: any) => r.id === prId)?.score).toBe(77);
    await a.close();
  });
});
