import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { zipSync, strToU8 } from 'fflate';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { MockGitHubActionsClient } from '../src/adapters/mocks.js';
import { CiIngestService } from '../src/modules/ci/ingest-service.js';
import { ConfigError } from '../src/platform/errors.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const zip = (o: unknown) => zipSync({ 'devdigest-result.json': strToU8(JSON.stringify(o)) });
const good = (runId: number, over: Record<string, unknown> = {}) => ({
  findings_count: 2, critical: 1, warning: 1, suggestion: 0, cost_usd: null, agent: 'rev',
  repository_id: 42, repository: 'o/r', commit_sha: 'abc', run_id: runId, run_attempt: 1,
  run_url: `https://github.com/o/r/actions/runs/${runId}`, manifest_version: 'mv', verdict: 'REQUEST_CHANGES',
  pr_number: 5, ...over,
});
const mkRun = (id: number, over: Record<string, unknown> = {}) => ({
  id, runAttempt: 1, headSha: 'abc', repositoryId: 42, htmlUrl: 'u', event: 'pull_request',
  status: 'completed', conclusion: 'success', pullRequestNumbers: [5], createdAt: '2026-01-01T00:00:00Z', ...over,
});

d('CiIngestService (Postgres)', () => {
  let pg: PgFixture;
  let ws: string;
  let otherWs: string;
  let agentId: string;
  let gh: MockGitHubActionsClient;
  let svc: CiIngestService;

  const feed = (id: number, json: unknown, runOver: Record<string, unknown> = {}) => {
    gh.setRuns('devdigest-rev.yml', [...(gh.runs['devdigest-rev.yml'] ?? []), mkRun(id, runOver) as never]);
    gh.setArtifacts(id, [{ id: 100 + id, name: 'devdigest-result', sizeInBytes: 10, expired: false }]);
    gh.setZip(100 + id, zip(json));
  };
  const counts = async () => ({
    ci: (await pg.handle.db.select().from(t.ciRuns)).length,
    ar: (await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.source, 'ci'))).length,
  });

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    [{ id: ws }] = (await db.insert(t.workspaces).values({ name: 'a' }).returning()) as { id: string }[];
    [{ id: otherWs }] = (await db.insert(t.workspaces).values({ name: 'b' }).returning()) as { id: string }[];
    const [ag] = await db.insert(t.agents).values({
      workspaceId: ws, name: 'rev', provider: 'openrouter', model: 'm', systemPrompt: 's', ciFailOn: 'warning',
    }).returning();
    agentId = ag!.id;
    await db.insert(t.ciInstallations).values({
      workspaceId: ws, agentId, repo: 'o/r', targetType: 'gha', workflowPath: '.github/workflows/devdigest-rev.yml',
    });
    gh = new MockGitHubActionsClient();
    gh.repository = { id: 42, fullName: 'o/r' };
    gh.setCommits(5, ['abc']);
    svc = new CiIngestService({ db, githubActions: async () => gh } as never, { warn: () => {} });
  });
  afterAll(async () => { await pg?.stop(); });

  it('refresh without a token raises ConfigError and stores nothing', async () => {
    const noToken = new CiIngestService(
      { db: pg.handle.db, githubActions: async () => { throw new ConfigError('GITHUB_TOKEN is not configured'); } } as never,
    );
    await expect(noToken.refresh(ws)).rejects.toBeInstanceOf(ConfigError);
    expect(await counts()).toEqual({ ci: 0, ar: 0 });
  });

  it('rejects invalid, wrong-SHA and wrong-repo artifacts: 0 rows', async () => {
    feed(1, { findings_count: 1 });
    feed(2, good(2, { commit_sha: 'evil' }), { headSha: 'evil' }); // not in the PR commits
    feed(3, good(3, { repository_id: 99 }));
    const res = await svc.refresh(ws);
    expect(res.ingested).toBe(0);
    expect(res.rejected.map((r) => [r.run_id, r.code])).toEqual([[1, 422], [2, 422], [3, 422]]);
    expect(await counts()).toEqual({ ci: 0, ar: 0 });
  });

  it('stores a valid run once, with a null PR for an unknown PR and a null cost', async () => {
    gh.setRuns('devdigest-rev.yml', []);
    feed(7, good(7, { model: 'm1', duration_ms: 1500 }));
    expect((await svc.refresh(ws)).ingested).toBe(1);
    // expect: second refresh is a duplicate, still 1 + 1
    const again = await svc.refresh(ws);
    expect(again).toMatchObject({ ingested: 0, duplicates: 1 });
    expect(await counts()).toEqual({ ci: 1, ar: 1 });
    const [ci] = await pg.handle.db.select().from(t.ciRuns);
    const [ar] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, ci!.agentRunId!));
    expect(ci).toMatchObject({ repo: 'o/r', prNumber: 5, commitSha: 'abc', ghRunId: 7, costUsd: null, source: 'ci',
      agentId, githubUrl: 'u', model: 'm1', durationMs: 1500, findingsCount: 2, verdict: 'REQUEST_CHANGES' });
    expect(ci!.ciInstallationId).not.toBeNull();
    expect(ar).toMatchObject({ prId: null, costUsd: null, blockers: 2, status: 'done', agentId });
    expect((await pg.handle.db.select().from(t.runTraces).where(eq(t.runTraces.runId, ar!.id))).length).toBe(1);
  });

  it('a re-run (attempt 2) is stored once as a second row', async () => {
    gh.setRuns('devdigest-rev.yml', []);
    feed(7, good(7, { run_attempt: 2 }), { runAttempt: 2 });
    expect((await svc.refresh(ws)).ingested).toBe(1);
    expect(await svc.refresh(ws)).toMatchObject({ ingested: 0, duplicates: 1 });
    const rows = await pg.handle.db.select().from(t.ciRuns).where(eq(t.ciRuns.ghRunId, 7));
    expect(rows.map((r) => r.ghRunAttempt).sort()).toEqual([1, 2]);
  });

  it('a failing ci_runs insert leaves no agent run behind (one transaction)', async () => {
    const before = await counts();
    const traces = async () => (await pg.handle.db.select().from(t.runTraces)).length;
    const tracesBefore = await traces();
    await pg.handle.db.execute(sql`alter table ci_runs add constraint test_fail check (gh_run_id <> 9)`);
    gh.setRuns('devdigest-rev.yml', []);
    feed(9, good(9));
    expect((await svc.refresh(ws)).ingested).toBe(0);
    expect(await counts()).toEqual(before);
    expect(await traces()).toBe(tracesBefore);
    // expect: the same run is stored once the failure is gone, so only the constraint blocked it
    await pg.handle.db.execute(sql`alter table ci_runs drop constraint test_fail`);
    expect((await svc.refresh(ws)).ingested).toBe(1);
  });

  it('links a run to a PR the studio knows', async () => {
    const db = pg.handle.db;
    const [repo] = await db.insert(t.repos).values({ workspaceId: ws, owner: 'o', name: 'r', fullName: 'o/r' }).returning();
    const [pr] = await db.insert(t.pullRequests).values({
      workspaceId: ws, repoId: repo!.id, number: 6, title: 't', author: 'a', branch: 'b', base: 'main', headSha: 'abc', status: 'open',
    } as never).returning();
    gh.setRuns('devdigest-rev.yml', []);
    gh.setCommits(6, ['abc']);
    feed(8, good(8, { pr_number: 6 }), { pullRequestNumbers: [6] });
    expect((await svc.refresh(ws)).ingested).toBe(1);
    const [ci] = await db.select().from(t.ciRuns).where(eq(t.ciRuns.ghRunId, 8));
    expect((await svc.getRun(ws, ci!.id)).pr_id).toBe(pr!.id);
  });

  it('scopes list and get by workspace; pages without repeats', async () => {
    const page = await svc.listRuns(ws, { offset: 0, limit: 50 });
    expect(page.items).toHaveLength(4); // runs 7 (two attempts), 9 and 8
    expect(page.next_offset).toBeNull();
    expect((await svc.listRuns(otherWs, { offset: 0, limit: 50 })).items).toHaveLength(0);
    await expect(svc.getRun(otherWs, page.items[0]!.id)).rejects.toMatchObject({ statusCode: 404 });
    expect((await svc.getRun(ws, page.items[0]!.id)).agent).toBe('rev');
  });

  it('keeps ci_runs with a null installation when the agent is deleted', async () => {
    await pg.handle.db.delete(t.agents).where(eq(t.agents.id, agentId));
    const [ci] = await pg.handle.db.select().from(t.ciRuns);
    expect(ci).toMatchObject({ ciInstallationId: null, agentId: null });
  });
});
