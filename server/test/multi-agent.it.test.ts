import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { ReviewRepository } from '../src/modules/reviews/repository.js';
import * as t from '../src/db/schema.js';
import type { MultiRun, MultiRunFindings, RunEstimate } from '@devdigest/shared/contracts/multi-agent.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

type App = Awaited<ReturnType<typeof buildApp>>;
const T0 = Date.parse('2026-12-17T10:00:00Z');
const at = (ms: number) => new Date(T0 + ms);

d('multi-agent reads (Postgres)', () => {
  let pg: PgFixture;
  let app: App;
  let ws: string;
  let prId: string;
  let emptyPrId: string;
  let multiId: string;
  let failedMultiId: string;
  let agentIds: string[];
  let runIds: string[];

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    ws = (await seed(db)).workspaceId;
    // build the app first: startup marks stale `running` runs as failed, which would hide the queued case
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({ config, db });
    await app.ready();
    const [repo] = await db.insert(t.repos).values({ workspaceId: ws, owner: 'a', name: 'r', fullName: 'a/r' }).returning();
    const mkPr = async (number: number) =>
      (await db.insert(t.pullRequests).values({
        workspaceId: ws, repoId: repo!.id, number, title: 'p', author: 'a', branch: 'b', base: 'main', headSha: 's',
      }).returning())[0]!.id;
    prId = await mkPr(1);
    emptyPrId = await mkPr(2);

    const mkAgent = async (name: string) =>
      (await db.insert(t.agents).values({ workspaceId: ws, name, provider: 'openai', model: 'm', systemPrompt: 'p' }).returning())[0]!.id;
    agentIds = [await mkAgent('A-done'), await mkAgent('B-failed'), await mkAgent('C-queued')];

    // older multi-run (all failed) and the newest one (done / failed / queued)
    const [old] = await db.insert(t.multiAgentRuns).values({ workspaceId: ws, prId, ranAt: at(-60_000), agentIds: [agentIds[1]!] }).returning();
    failedMultiId = old!.id;
    await db.insert(t.agentRuns).values({ workspaceId: ws, agentId: agentIds[1]!, prId, ranAt: at(-60_000), status: 'failed', startedAt: at(-60_000), multiAgentRunId: failedMultiId });

    const [multi] = await db.insert(t.multiAgentRuns).values({ workspaceId: ws, prId, ranAt: at(0), agentIds }).returning();
    multiId = multi!.id;
    const base = { workspaceId: ws, prId, multiAgentRunId: multiId };
    const runs = await db.insert(t.agentRuns).values([
      { ...base, agentId: agentIds[0]!, ranAt: at(1), status: 'done', startedAt: at(1), costUsd: 0.5, findingsCount: 2 },
      { ...base, agentId: agentIds[1]!, ranAt: at(2), status: 'failed', startedAt: at(2), error: 'boom' },
      { ...base, agentId: agentIds[2]!, ranAt: at(3), status: 'running', startedAt: null },
    ]).returning();
    runIds = runs.map((r) => r.id);

    const [review] = await db.insert(t.reviews).values({ workspaceId: ws, prId, agentId: agentIds[0]!, runId: runIds[0]!, kind: 'review' }).returning();
    await db.insert(t.findings).values(
      [1, 2].map((n) => ({
        reviewId: review!.id, file: 'src/a.ts', startLine: n, endLine: n, severity: 'WARNING', category: 'bug',
        title: `Finding ${n}`, rationale: 'because', confidence: 0.9,
      })),
    );

    // estimate data: 12 done local runs for agent A, newest ones cost 1, oldest 2 have null cost
    await db.insert(t.agentRuns).values(
      Array.from({ length: 12 }, (_, i) => ({
        workspaceId: ws, agentId: agentIds[0]!, prId, ranAt: at(-1_000_000 - i * 1000), status: 'done',
        durationMs: 1000, costUsd: i >= 10 ? null : 1,
      })),
    );

  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const get = async <T>(url: string) => {
    const res = await app.inject({ method: 'GET', url });
    return { code: res.statusCode, body: res.json() as T };
  };

  it('statuses done / failed / queued, multi status running', async () => {
    const { code, body } = await get<MultiRun>(`/multi-runs/${multiId}`);
    expect(code).toBe(200);
    expect(body.runs.map((r) => r.status)).toEqual(['done', 'failed', 'queued']);
    expect(body.runs.map((r) => r.agent_name)).toEqual(['A-done', 'B-failed', 'C-queued']);
    expect(body.status).toBe('running');
  });

  it('all failed -> failed', async () => {
    expect((await get<MultiRun>(`/multi-runs/${failedMultiId}`)).body.status).toBe('failed');
  });

  it('other workspace -> 404', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const otherApp = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { auth: { currentUser: async () => ({ id: 'u2' }), currentWorkspace: async () => ({ id: other!.id }) } as never },
    });
    try {
      expect((await otherApp.inject({ method: 'GET', url: `/multi-runs/${multiId}` })).statusCode).toBe(404);
      expect((await otherApp.inject({ method: 'GET', url: `/multi-runs/${multiId}/findings` })).statusCode).toBe(404);
    } finally {
      await otherApp.close();
    }
  });

  it('latest returns the newest; null for a PR without one', async () => {
    expect((await get<{ multi_run: MultiRun }>(`/pulls/${prId}/multi-runs/latest`)).body.multi_run.id).toBe(multiId);
    expect((await get<{ multi_run: null }>(`/pulls/${emptyPrId}/multi-runs/latest`)).body).toEqual({ multi_run: null });
  });

  it('findings: one attribution per finding with six fields', async () => {
    const { body } = await get<MultiRunFindings>(`/multi-runs/${multiId}/findings`);
    expect(body.findings).toHaveLength(2);
    for (const f of body.findings) {
      expect(Object.keys(f.attribution).sort()).toEqual(['agent_id', 'agent_name', 'finding_id', 'review_id', 'run_id', 'source']);
      expect(f.attribution.agent_name).toBe('A-done');
      expect(f.attribution.run_id).toBe(runIds[0]);
    }
  });

  it('estimate uses the last 10 runs; null cost -> mean_cost_usd null', async () => {
    const ok = (await get<RunEstimate>(`/multi-runs/estimate?agent_ids=${agentIds[0]}`)).body;
    expect(ok.agents[0]!.sample_size).toBe(10);
    expect(ok.agents[0]!.mean_cost_usd).toBeCloseTo(0.95) // 9 x 1 + the 0.5 run of the multi-run, over 10;
    const none = (await get<RunEstimate>(`/multi-runs/estimate?agent_ids=${agentIds[1]}`)).body;
    expect(none.agents[0]!.sample_size).toBe(0);
    expect(none.agents[0]!.mean_cost_usd).toBeNull();
  });

  it('estimate: unknown agent id -> 422', async () => {
    const res = await get(`/multi-runs/estimate?agent_ids=00000000-0000-4000-8000-000000000000`);
    expect(res.code).toBe(422);
  });

  it('deleted run -> run_deleted; deleted agent -> null agent, finding text unchanged (runs last)', async () => {
    // delete B's run through the API
    expect((await app.inject({ method: 'DELETE', url: `/runs/${runIds[1]}` })).statusCode).toBe(200);
    let body = (await get<MultiRun>(`/multi-runs/${multiId}`)).body;
    expect(body.runs[1]).toMatchObject({ run_deleted: true, run_id: null, status: null, agent_name: 'B-failed' });

    // delete agent A: its run stays (agent_id set null) and is matched by elimination
    await pg.handle.db.delete(t.agents).where(eq(t.agents.id, agentIds[0]!));
    const res = await get<MultiRun>(`/multi-runs/${multiId}`);
    expect(res.code).toBe(200);
    body = res.body;
    expect(body.runs[0]).toMatchObject({ run_deleted: false, agent_id: null, agent_name: null, status: 'done' });
    const f = (await get<MultiRunFindings>(`/multi-runs/${multiId}/findings`)).body;
    expect(f.findings).toHaveLength(2);
    expect(f.findings[0]!.attribution).toMatchObject({ agent_id: null, agent_name: null });
    expect(f.findings[0]!.finding.title).toBe('Finding 1');
  });

  it('a cancelled or interrupted run keeps a reason the column can show (AC-23)', async () => {
    const db = pg.handle.db;
    const add = async () => (await db.insert(t.agentRuns).values({ workspaceId: ws, prId, status: 'running' }).returning())[0]!.id;
    const errorOf = async (id: string) => (await db.select().from(t.agentRuns).where(eq(t.agentRuns.id, id)))[0];
    const cancelled = await add();
    await app.inject({ method: 'POST', url: `/runs/${cancelled}/cancel` });
    expect(await errorOf(cancelled)).toMatchObject({ status: 'cancelled', error: 'Run cancelled by user' });
    const orphan = await add();
    await new ReviewRepository(db).reapStaleRunningRuns();
    expect(await errorOf(orphan)).toMatchObject({ status: 'failed', error: 'Interrupted by a server restart' });
  });
});
