import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, sql, count } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { EvalRunService, INTERRUPTED_ERROR } from '../src/modules/eval/run-service.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[eval-pipeline] Docker not available — skipping integration tests.');
}

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

const REVIEW_FIXTURE = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
  ],
};

const caseBody = (name: string) => ({
  name,
  diff: DIFF,
  pr_meta: { title: 'Add stripe key', body: 'adds a key' },
  expected: {
    strict: false,
    expectations: [
      {
        id: 'e1',
        kind: 'must_find',
        file: 'src/config.ts',
        start_line: 11,
        end_line: 11,
        severity: null,
        category: null,
        note: null,
      },
    ],
  },
  notes: null,
});

const UNKNOWN = '00000000-0000-4000-8000-0000000000aa';

d('eval pipeline (Postgres)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof makeApp>>;

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: {
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        llm: { openai: new MockLLMProvider('openai', { structured: REVIEW_FIXTURE }) },
      },
    });
  }

  const db = () => pg.handle.db;
  let seq = 0;

  async function newAgent(prompt = 'Review the diff.') {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `Eval Agent ${seq++}`, provider: 'openai', model: 'gpt-4o-mini', system_prompt: prompt },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  async function newSkill() {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: `eval-skill-${seq++}`, type: 'custom', body: 'Flag hardcoded secrets.' },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  async function addCase(kind: 'agents' | 'skills', id: string, name = `case-${seq++}`) {
    const res = await app.inject({ method: 'POST', url: `/${kind}/${id}/eval-cases`, payload: caseBody(name) });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; name: string };
  }

  async function waitRun(runId: string) {
    for (let i = 0; i < 400; i++) {
      const res = await app.inject({ method: 'GET', url: `/eval-runs/${runId}` });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      if (body.status !== 'queued' && body.status !== 'running') return body;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('eval run did not finish');
  }

  async function startRun(kind: 'agents' | 'skills', id: string, payload: object = {}) {
    const res = await app.inject({ method: 'POST', url: `/${kind}/${id}/eval-runs`, payload });
    expect(res.statusCode).toBe(202);
    return waitRun(res.json().id);
  }

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    app = await makeApp();
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  it('migrations: eval_runs_legacy kept, new tables exist, CHECK rejects mismatched owner', async () => {
    const legacy = await db().execute(
      sql`select column_name from information_schema.columns where table_name = 'eval_runs_legacy'`,
    );
    // The legacy copy exists (empty here: a fresh DB had no template-era rows to copy).
    expect(legacy.length).toBeGreaterThan(0);
    const fresh = await db().execute(
      sql`select table_name from information_schema.tables where table_name in ('eval_runs','eval_run_results','eval_datasets')`,
    );
    expect(fresh.length).toBe(3);

    const [ws] = await db().select().from(t.workspaces);
    const agentId = await newAgent();
    const skillId = await newSkill();
    // owner_kind='agent' with a skill_id and owner_id not equal to agent_id must be rejected.
    await expect(
      db().insert(t.evalCases).values({
        workspaceId: ws!.id,
        ownerKind: 'agent',
        ownerId: agentId,
        agentId,
        skillId,
        name: 'bad-owner',
      }),
    ).rejects.toThrow();
  });

  it('case + run through the routes -> done; reviews/findings/agent_runs untouched', async () => {
    const countsOf = async () => {
      const [r] = await db().select({ n: count() }).from(t.reviews);
      const [f] = await db().select({ n: count() }).from(t.findings);
      const [a] = await db().select({ n: count() }).from(t.agentRuns);
      return [r!.n, f!.n, a!.n];
    };
    const before = await countsOf();
    const agentId = await newAgent();
    await addCase('agents', agentId);
    const run = await startRun('agents', agentId);
    // Mock returns the one finding the case expects -> pass.
    expect(run.status).toBe('done');
    expect(run.metrics.cases_passed).toBe(1);
    expect(run.results.length).toBe(1);
    expect(await countsOf()).toEqual(before);

    const active = await app.inject({ method: 'GET', url: '/eval-runs/active' });
    // /eval-runs/active is not shadowed by /:id.
    expect(active.statusCode).toBe(200);
    expect(active.json()).toEqual([]);
  });

  it('a no-body POST also starts a run (empty {} accepted)', async () => {
    const agentId = await newAgent();
    await addCase('agents', agentId);
    const res = await app.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` });
    expect(res.statusCode).toBe(202);
    await waitRun(res.json().id);
  });

  it('foreign / unknown ids -> 404 or 422', async () => {
    const [ws] = await db().select().from(t.workspaces);
    const [otherWs] = await db().insert(t.workspaces).values({ name: 'Other', slug: `other-${seq++}` } as never).returning();
    const [otherAgent] = await db()
      .insert(t.agents)
      .values({
        workspaceId: otherWs!.id,
        name: 'Foreign',
        provider: 'openai',
        model: 'gpt-4o-mini',
        systemPrompt: 'x',
        enabled: true,
        version: 1,
      })
      .returning();
    const [otherCase] = await db()
      .insert(t.evalCases)
      .values({
        workspaceId: otherWs!.id,
        ownerKind: 'agent',
        ownerId: otherAgent!.id,
        agentId: otherAgent!.id,
        name: 'foreign-case',
        inputDiff: DIFF,
        expectedOutput: caseBody('x').expected,
      })
      .returning();
    const [otherRun] = await db()
      .insert(t.evalRuns)
      .values({
        workspaceId: otherWs!.id,
        ownerKind: 'agent',
        ownerId: otherAgent!.id,
        agentId: otherAgent!.id,
        status: 'done',
        scope: 'full',
        datasetVersion: 1,
      })
      .returning();
    expect(ws!.id).not.toBe(otherWs!.id);

    const mine = await newAgent();
    const myRun = await (async () => {
      await addCase('agents', mine);
      return startRun('agents', mine);
    })();

    const get = (url: string) => app.inject({ method: 'GET', url });
    const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url, payload });

    expect((await get(`/eval-cases/${otherCase!.id}`)).statusCode).toBe(404);
    expect((await get(`/eval-cases/${UNKNOWN}`)).statusCode).toBe(404);
    expect((await get(`/agents/${otherAgent!.id}/eval-cases`)).statusCode).toBe(404);
    expect((await get(`/eval-runs/${otherRun!.id}`)).statusCode).toBe(404);
    expect((await get(`/eval-runs/compare?base=${otherRun!.id}&head=${myRun.id}`)).statusCode).toBe(404);
    expect((await get(`/eval-runs/compare?base=${myRun.id}&head=${otherRun!.id}`)).statusCode).toBe(404);
    expect((await post(`/eval-runs/${otherRun!.id}/promote`)).statusCode).toBe(404);
    expect((await post(`/agents/${otherAgent!.id}/eval-runs`)).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/eval-cases/${otherCase!.id}` })).statusCode).toBe(404);

    // Subset: a case id that belongs to another owner -> 422.
    const subset = await post(`/agents/${mine}/eval-runs`, { case_ids: [otherCase!.id] });
    expect(subset.statusCode).toBe(422);

    // Skill run: host agent from another workspace, then an agent that is not linked -> 422.
    const skillId = await newSkill();
    await addCase('skills', skillId);
    expect((await post(`/skills/${skillId}/eval-runs`, { host_agent_id: otherAgent!.id })).statusCode).toBeGreaterThanOrEqual(404);
    expect((await post(`/skills/${skillId}/eval-runs`, { host_agent_id: otherAgent!.id })).statusCode).not.toBe(202);
    const unlinked = await post(`/skills/${skillId}/eval-runs`, { host_agent_id: mine });
    expect(unlinked.statusCode).toBe(422);
    const none = await post(`/skills/${skillId}/eval-runs`);
    expect(none.statusCode).toBe(422);
  });

  it('compare across owners -> 422', async () => {
    const a = await newAgent();
    const b = await newAgent();
    await addCase('agents', a);
    await addCase('agents', b);
    const ra = await startRun('agents', a);
    const rb = await startRun('agents', b);
    const res = await app.inject({ method: 'GET', url: `/eval-runs/compare?base=${ra.id}&head=${rb.id}` });
    expect(res.statusCode).toBe(422);
  });

  it('deleting an agent removes its cases, datasets, runs and results', async () => {
    const agentId = await newAgent();
    const c = await addCase('agents', agentId);
    const run = await startRun('agents', agentId);
    const del = await app.inject({ method: 'DELETE', url: `/agents/${agentId}` });
    expect(del.statusCode).toBeLessThan(300);
    expect(await db().select().from(t.evalCases).where(eq(t.evalCases.agentId, agentId))).toHaveLength(0);
    expect(await db().select().from(t.evalDatasets).where(eq(t.evalDatasets.agentId, agentId))).toHaveLength(0);
    expect(await db().select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId))).toHaveLength(0);
    expect(await db().select().from(t.evalRunResults).where(eq(t.evalRunResults.runId, run.id))).toHaveLength(0);
    expect(c.id).toBeTruthy();
  });

  it('deleting a skill removes its cases, datasets, runs and results', async () => {
    const host = await newAgent();
    const skillId = await newSkill();
    const link = await app.inject({ method: 'POST', url: `/agents/${host}/skills`, payload: { skill_id: skillId } });
    expect(link.statusCode).toBeLessThan(300);
    await addCase('skills', skillId);
    const run = await startRun('skills', skillId, { host_agent_id: host });
    expect(run.status).toBe('done');
    const del = await app.inject({ method: 'DELETE', url: `/skills/${skillId}` });
    expect(del.statusCode).toBeLessThan(300);
    expect(await db().select().from(t.evalCases).where(eq(t.evalCases.skillId, skillId))).toHaveLength(0);
    expect(await db().select().from(t.evalDatasets).where(eq(t.evalDatasets.skillId, skillId))).toHaveLength(0);
    expect(await db().select().from(t.evalRuns).where(eq(t.evalRuns.skillId, skillId))).toHaveLength(0);
    expect(await db().select().from(t.evalRunResults).where(eq(t.evalRunResults.runId, run.id))).toHaveLength(0);
  });

  it('reaper fails queued/running runs left by a dead process', async () => {
    const [ws] = await db().select().from(t.workspaces);
    const agentId = await newAgent();
    const [row] = await db()
      .insert(t.evalRuns)
      .values({
        workspaceId: ws!.id,
        ownerKind: 'agent',
        ownerId: agentId,
        agentId,
        status: 'running',
        scope: 'full',
        datasetVersion: 1,
      })
      .returning();
    const reaped = await new EvalRunService(app.container).reapInterrupted();
    expect(reaped).toBeGreaterThanOrEqual(1);
    const [after] = await db().select().from(t.evalRuns).where(eq(t.evalRuns.id, row!.id));
    expect(after!.status).toBe('failed');
    expect(after!.error).toBe(INTERRUPTED_ERROR);
  });

  it('promote: one new agent version with the frozen config; no-op promote adds none', async () => {
    const agentId = await newAgent('Prompt A');
    await addCase('agents', agentId);
    const run = await startRun('agents', agentId);

    // Same config as the run -> "Already current" (422), no new version.
    const versions = async () =>
      (await db().select().from(t.agentVersions).where(eq(t.agentVersions.agentId, agentId))).length;
    const links = async () =>
      (await db().select().from(t.agentSkills).where(eq(t.agentSkills.agentId, agentId))).length;
    const v1 = await versions();
    const noop = await app.inject({ method: 'POST', url: `/eval-runs/${run.id}/promote` });
    expect(noop.statusCode).toBe(422);
    expect(await versions()).toBe(v1);

    // Change the prompt, then promote the old run: exactly one new version, frozen prompt restored.
    const put = await app.inject({ method: 'PUT', url: `/agents/${agentId}`, payload: { system_prompt: 'Prompt B' } });
    expect(put.statusCode).toBe(200);
    const v2 = await versions();
    expect(v2).toBe(v1 + 1);
    const linksBefore = await links();
    const promoted = await app.inject({ method: 'POST', url: `/eval-runs/${run.id}/promote` });
    expect(promoted.statusCode).toBe(200);
    expect(promoted.json().new_version).toBe(v2 + 1);
    expect(await versions()).toBe(v2 + 1);
    expect(await links()).toBe(linksBefore);
    const [agent] = await db().select().from(t.agents).where(eq(t.agents.id, agentId));
    expect(agent!.systemPrompt).toBe('Prompt A');
    const [latest] = await db()
      .select()
      .from(t.agentVersions)
      .where(eq(t.agentVersions.agentId, agentId))
      .orderBy(sql`version desc`)
      .limit(1);
    expect((latest!.configJson as { system_prompt: string }).system_prompt).toBe('Prompt A');

    // Promoting again is a no-op now.
    const again = await app.inject({ method: 'POST', url: `/eval-runs/${run.id}/promote` });
    expect(again.statusCode).toBe(422);
    expect(await versions()).toBe(v2 + 1);
  });

  it('dashboard and history p95 <= 500 ms on a 500-run fixture', async () => {
    const [ws] = await db().select().from(t.workspaces);
    const agentId = await newAgent();
    const base = Date.now() - 400 * 3_600_000;
    const metrics = {
      recall: 0.8, precision: 0.7, grounding_pass_rate: 1, invalid_citations: 0, citations_total: 3,
      tp: 4, fp: 2, missed: 1, unlabeled: 0, cases_passed: 3, cases_total: 4,
    };
    await db()
      .insert(t.evalRuns)
      .values(
        Array.from({ length: 500 }, (_, i) => ({
          workspaceId: ws!.id,
          ownerKind: 'agent' as const,
          ownerId: agentId,
          agentId,
          status: 'done' as const,
          scope: 'full',
          trials: 1,
          datasetVersion: 1 + Math.floor(i / 100),
          caseIds: [],
          model: 'gpt-4o-mini',
          provider: 'openai',
          promptVersionLabel: 'v1',
          frozenCases: [{ filler: 'x'.repeat(2000) }],
          config: { filler: 'x'.repeat(2000) },
          metrics,
          costUsd: 0.01,
          durationMs: 1000,
          startedAt: new Date(base + i * 3_600_000),
          finishedAt: new Date(base + i * 3_600_000 + 1000),
        })),
      );
    const p95 = async (url: string) => {
      const times: number[] = [];
      for (let i = 0; i < 20; i++) {
        const t0 = performance.now();
        const res = await app.inject({ method: 'GET', url });
        times.push(performance.now() - t0);
        expect(res.statusCode).toBe(200);
      }
      times.sort((a, b) => a - b);
      return times[Math.ceil(times.length * 0.95) - 1]!;
    };
    expect(await p95(`/agents/${agentId}/eval-overview?days=all`)).toBeLessThanOrEqual(500);
    expect(await p95('/eval-dashboard')).toBeLessThanOrEqual(500);
  });
});
