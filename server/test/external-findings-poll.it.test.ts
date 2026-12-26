import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { vi } from 'vitest';
import type { PrMeta, PrReviewComment, RepoRef } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const pr = (number: number, status: PrMeta['status'] = 'open'): PrMeta => ({
  number, title: `pr ${number}`, author: 'dev1', branch: 'f', base: 'main', head_sha: `sha${number}`,
  additions: 1, deletions: 0, files_count: 1, status,
  opened_at: '2026-06-01T00:00:00Z', updated_at: '2026-06-01T03:00:00Z',
});

const comment = (id: number): PrReviewComment => ({
  id, path: 'src/a.ts', line: 4, original_line: 4, side: 'RIGHT', body: `issue ${id}\ndetails`, user: 'Copilot',
  created_at: '2026-12-20T00:00:00Z', html_url: `https://github.com/acme/r/pull/1#discussion_r${id}`,
  in_reply_to_id: null, is_outdated: false, user_type: 'Bot',
});

/** Mock that counts PR-list calls and can fail the comment read for chosen PR numbers. */
class PollGitHub extends MockGitHubClient {
  listPullCalls = 0;
  readNumbers: number[] = [];
  constructor(private list: PrMeta[], private failOn: number[] = [], comments: PrReviewComment[] = []) {
    super({ comments });
  }
  override async listPullRequests(_repo: RepoRef): Promise<PrMeta[]> {
    this.listPullCalls++;
    return this.list;
  }
  override async listAllReviewComments(repo: RepoRef, n: number, opts: { limit?: number } = {}) {
    this.readNumbers.push(n);
    if (this.failOn.includes(n)) throw new Error('boom');
    return super.listAllReviewComments(repo, n, opts);
  }
}

d('poll imports external comments (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function newRepo(): Promise<string> {
    const name = `poll${++seq}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    return repo!.id;
  }

  const app = (gh: MockGitHubClient) =>
    buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { secrets: new MockSecretsProvider(), embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }), github: gh },
    });

  /** Wait until the background import has read `n` PRs and written its state rows. */
  async function waitImports(repoId: string, count: number) {
    await vi.waitFor(async () => {
      const rows = await pg.handle.db
        .select({ id: t.prExternalImports.prId })
        .from(t.prExternalImports)
        .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prExternalImports.prId))
        .where(eq(t.pullRequests.repoId, repoId));
      expect(rows.length).toBe(count);
    }, { timeout: 10_000, interval: 50 });
  }

  it('responds before imports finish; the imports still land (AC-46b)', async () => {
    const repoId = await newRepo();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    class Gated extends PollGitHub {
      override async listAllReviewComments(repo: RepoRef, n: number, opts: { limit?: number } = {}) {
        await gate;
        return super.listAllReviewComments(repo, n, opts);
      }
    }
    const gh = new Gated([pr(1)], [], [comment(11)]);
    const res = await (await app(gh)).inject({ method: 'POST', url: `/repos/${repoId}/poll` });
    // expected: the poll answered while the comment read is still blocked
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ synced: 1, reviewTriggered: false, comments_import_queued: true });
    expect(await pg.handle.db.select().from(t.prExternalImports)).not.toContainEqual(expect.objectContaining({ lastError: expect.anything() }));
    release();
    // expected: the finding lands. The state row alone is no proof: it is written as a claim before the comments are read
    await vi.waitFor(async () => {
      const found = await pg.handle.db.select().from(t.findings).where(eq(t.findings.externalId, 11));
      expect(found.length).toBeGreaterThan(0);
    }, { timeout: 10_000, interval: 50 });
  });

  it('3 PRs: skips closed unchanged, one failure does not stop the others', async () => {
    const repoId = await newRepo();
    const gh = new PollGitHub([pr(1), pr(2, 'closed'), pr(3)], [3], [comment(11)]);
    const a = await app(gh);
    const first = await a.inject({ method: 'POST', url: `/repos/${repoId}/poll` });
    expect(first.json()).toMatchObject({ synced: 3, reviewTriggered: false });
    // First poll reads all 3 PRs (closed one was never imported); #3 fails (state row is still saved).
    await waitImports(repoId, 3);
    expect([...gh.readNumbers].sort()).toEqual([1, 2, 3]);
    gh.readNumbers = [];
    await a.inject({ method: 'POST', url: `/repos/${repoId}/poll` });
    await vi.waitFor(() => expect(gh.readNumbers.length).toBe(1), { timeout: 10_000, interval: 50 });
    // Closed PR #2 is unchanged since its last import; #3 failed a moment ago and is inside the
    // claim window (no hammering after a failure), so only #1 is read.
    await new Promise((r) => setTimeout(r, 200));
    expect([...gh.readNumbers].sort()).toEqual([1]);
    expect(gh.listPullCalls).toBe(2);
  });

  it('PR rows are synced even when every import fails', async () => {
    const repoId = await newRepo();
    const gh = new PollGitHub([pr(1), pr(2)], [1, 2]);
    const res = await (await app(gh)).inject({ method: 'POST', url: `/repos/${repoId}/poll` });
    expect(res.json()).toMatchObject({ synced: 2 });
    await waitImports(repoId, 2);
    const rows = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.repoId, repoId));
    expect(rows).toHaveLength(2);
    const [repo] = await pg.handle.db.select().from(t.repos).where(eq(t.repos.id, repoId));
    expect(repo!.lastPolledAt).not.toBeNull();
  });

  it('60 PRs: imports 50, leaves 10 for the next poll', async () => {
    const repoId = await newRepo();
    const gh = new PollGitHub(Array.from({ length: 60 }, (_, i) => pr(i + 1)));
    const a = await app(gh);
    const first = await a.inject({ method: 'POST', url: `/repos/${repoId}/poll` });
    expect(first.json()).toMatchObject({ synced: 60 });
    // Cap of 50 per poll.
    await waitImports(repoId, 50);
    expect(gh.readNumbers).toHaveLength(50);
    const done = new Set(gh.readNumbers);
    gh.readNumbers = [];
    await a.inject({ method: 'POST', url: `/repos/${repoId}/poll` });
    // Never-imported PRs go first, so the 10 left over are read in poll 2.
    const left = Array.from({ length: 60 }, (_, i) => i + 1).filter((n) => !done.has(n));
    expect(left).toHaveLength(10);
    await vi.waitFor(() => { for (const n of left) expect(gh.readNumbers).toContain(n); }, { timeout: 10_000, interval: 50 });
  });
});
