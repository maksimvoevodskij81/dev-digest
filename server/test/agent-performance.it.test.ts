import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import type { AgentPerf } from '@devdigest/shared/contracts/productionize.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

type App = Awaited<ReturnType<typeof buildApp>>;
const FROM = '2026-12-01T00:00:00.000Z';
const TO = '2026-12-10T00:00:00.000Z';
const q = `from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}`;
const at = (iso: string) => new Date(iso);

d('GET /agents/performance (Postgres)', () => {
  let pg: PgFixture;
  let app: App;
  let ws: string;
  let alpha: string;
  let otherAgent: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    ws = (await seed(db)).workspaceId;
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({ config, db });
    await app.ready();
    const [repo] = await db.insert(t.repos).values({ workspaceId: ws, owner: 'a', name: 'r', fullName: 'a/r' }).returning();
    const [pr] = await db.insert(t.pullRequests).values({
      workspaceId: ws, repoId: repo!.id, number: 1, title: 'p', author: 'a', branch: 'b', base: 'main', headSha: 's',
    }).returning();
    const prId = pr!.id;
    const mkAgent = async (workspaceId: string, name: string) =>
      (await db.insert(t.agents).values({ workspaceId, name, provider: 'openai', model: 'm-now', systemPrompt: 'p' }).returning())[0]!.id;
    alpha = await mkAgent(ws, 'Alpha');
    const beta = await mkAgent(ws, 'Beta');
    const gone = await mkAgent(ws, 'Gone');
    const [other] = await db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    otherAgent = await mkAgent(other!.id, 'Foreign');

    const run = (agentId: string | null, ranAt: string, over: Partial<typeof t.agentRuns.$inferInsert> = {}) => ({
      workspaceId: ws, agentId, prId, ranAt: at(ranAt), status: 'done', model: 'm-run', costUsd: 1, durationMs: 100, findingsCount: 0, ...over,
    });
    const inserted = await db.insert(t.agentRuns).values([
      run(alpha, FROM, { findingsCount: 3 }), // lower bound is inclusive
      run(alpha, TO, { costUsd: 100 }), // upper bound is exclusive
      run(alpha, '2026-12-05T00:00:00Z', { status: 'failed', costUsd: null, durationMs: null }),
      run(alpha, '2026-12-06T00:00:00Z', { status: 'queued', costUsd: 50 }),
      run(alpha, '2026-12-06T01:00:00Z', { status: 'running', costUsd: 50 }),
      run(alpha, '2026-11-30T23:59:59Z', { costUsd: 70 }), // before the period
      run(beta, '2026-12-03T00:00:00Z', { model: null, costUsd: 2 }),
      run(gone, '2026-12-03T00:00:00Z', { costUsd: 9 }),
      { ...run(otherAgent, '2026-12-03T00:00:00Z', { costUsd: 8 }), workspaceId: other!.id },
    ]).returning();
    // the agent of the last-but-two run is deleted: agent_id becomes null
    await db.delete(t.agents).where(eq(t.agents.id, gone));

    // one counted run with 3 findings: cost must not be tripled
    const [review] = await db.insert(t.reviews).values({ workspaceId: ws, prId, agentId: alpha, runId: inserted[0]!.id, kind: 'review' }).returning();
    await db.insert(t.findings).values(
      (['CRITICAL', 'WARNING', 'SUGGESTION'] as const).map((severity, i) => ({
        reviewId: review!.id, file: 'a.ts', startLine: i + 1, endLine: i + 1, severity, category: 'bug', title: `F${i}`, rationale: 'r', confidence: 0.9,
        acceptedAt: i === 0 ? new Date() : null, dismissedAt: i === 1 ? new Date() : null,
      })),
    );
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const get = async (qs: string) => {
    const res = await app.inject({ method: 'GET', url: `/agents/performance?${qs}` });
    return { code: res.statusCode, body: res.json() };
  };

  it('counts the right runs and does not multiply cost by findings', async () => {
    const { code, body } = await get(q);
    const perf = body as AgentPerf;
    expect(code).toBe(200);
    const row = (name: string) => perf.agents.find((a) => a.agent_name === name)!;
    // Alpha: FROM run (in), failed run (in, cost unknown); TO, queued, running, earlier runs are out
    expect(row('Alpha')).toMatchObject({
      runs: 2, unsuccessful_runs: 1, priced_runs: 1, total_cost_usd: 1, avg_cost_usd: 1, avg_latency_ms: 100,
      findings_total: 3, accepted: 1, dismissed: 1, decided: 2, accept_rate: 0.5, trend: [3],
      findings_by_severity: { CRITICAL: 1, WARNING: 1, SUGGESTION: 1 },
    });
    expect(row('Beta')).toMatchObject({ runs: 1, total_cost_usd: 2 });
    // deleted agent and the other workspace are not counted anywhere
    expect(perf.agents.map((a) => a.agent_name)).not.toContain('Gone');
    expect(perf.agents.map((a) => a.agent_name)).not.toContain('Foreign');
    expect(perf.summary).toMatchObject({ runs: 3, total_cost_usd: 3, priced_runs: 2, most_active_agent: 'Alpha', most_active_runs: 2 });
    expect(perf.cost_by_agent).toEqual([{ label: 'Beta', value: 2 }, { label: 'Alpha', value: 1 }]);
    expect(perf.cost_by_model).toEqual([{ label: 'unknown', value: 2 }, { label: 'm-run', value: 1 }]);
    expect(perf.period).toEqual({ from: FROM, to: TO });
  });

  it('agent_id filter equals the same agent row of the full response', async () => {
    const full = (await get(q)).body as AgentPerf;
    const one = (await get(`${q}&agent_id=${alpha}`)).body as AgentPerf;
    expect(one.agents).toEqual([full.agents.find((a) => a.agent_id === alpha)]);
    expect(one.summary.runs).toBe(2);
    expect(one.summary.total_cost_usd).toBe(1);
  });

  it('a period without runs keeps every agent with null metrics', async () => {
    const { body } = await get('from=2025-01-01T00:00:00Z&to=2025-01-02T00:00:00Z');
    // seeded agents + Alpha + Beta, all with 0 runs
    expect((body as AgentPerf).agents).toHaveLength(5);
    expect((body as AgentPerf).agents[0]).toMatchObject({ runs: 0, total_cost_usd: null, accept_rate: null, trend: [] });
    expect((body as AgentPerf).summary).toMatchObject({ runs: 0, total_cost_usd: null });
  });

  it('default period is the last 30 days', async () => {
    const { code, body } = await get('');
    const p = (body as AgentPerf).period;
    expect(code).toBe(200);
    expect(Date.parse(p.to) - Date.parse(p.from)).toBe(30 * 86_400_000);
  });

  it('from not before to -> 422; bad agent_id -> 422; unknown agent -> 404', async () => {
    expect((await get(`from=${encodeURIComponent(TO)}&to=${encodeURIComponent(FROM)}`)).code).toBe(422);
    expect((await get(`from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(FROM)}`)).code).toBe(422);
    expect((await get('agent_id=nope')).code).toBe(422);
    expect((await get(`${q}&agent_id=00000000-0000-4000-8000-000000000000`)).code).toBe(404);
    // an agent of another workspace is unknown here
    expect((await get(`${q}&agent_id=${otherAgent}`)).code).toBe(404);
  });
});
