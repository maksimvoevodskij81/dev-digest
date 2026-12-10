import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { and, eq, count, sql } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { EvalBatchService } from '../src/modules/eval/batch-service.js';
import { EvalRunService } from '../src/modules/eval/run-service.js';
import { EvalEstimateService } from '../src/modules/eval/estimate-service.js';
import { AppError } from '../src/platform/errors.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[eval-parity] Docker not available — skipping integration tests.');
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
      { id: 'e1', kind: 'must_find', file: 'src/config.ts', start_line: 11, end_line: 11, severity: null, category: null, note: null },
    ],
  },
  notes: null,
});

const noop = () => undefined;

d('eval parity (Postgres)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof makeApp>>;
  let llm: MockLLMProvider;
  const db = () => pg.handle.db;
  let seq = 0;

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    llm = new MockLLMProvider('openai', { structured: REVIEW_FIXTURE });
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient(), llm: { openai: llm } },
    });
  }

  async function newAgent(name = `Parity Agent ${seq++}`) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model: 'gpt-4o-mini', system_prompt: 'Review the diff.' },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  async function newSkill() {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: `parity-skill-${seq++}`, type: 'custom', body: 'Flag hardcoded secrets.' },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  async function link(agentId: string, skillId: string) {
    const res = await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skill_id: skillId } });
    expect(res.statusCode).toBeLessThan(300);
  }

  async function addCase(kind: 'agents' | 'skills', id: string, name = `case-${seq++}`) {
    const res = await app.inject({ method: 'POST', url: `/${kind}/${id}/eval-cases`, payload: caseBody(name) });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string };
  }

  async function addCases(agentId: string, n: number) {
    for (let i = 0; i < n; i += 20) {
      await Promise.all(
        Array.from({ length: Math.min(20, n - i) }, (_, k) => addCase('agents', agentId, `bulk-${i + k}`)),
      );
    }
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

  async function startSkillRun(skillId: string, hostId: string, payload: object = {}) {
    const res = await app.inject({
      method: 'POST',
      url: `/skills/${skillId}/eval-runs`,
      payload: { host_agent_id: hostId, ...payload },
    });
    expect(res.statusCode).toBe(202);
    return waitRun(res.json().id);
  }

  /** Clean slate for batch tests: no batches, runs or cases (agents/skills stay). */
  async function wipeEval() {
    await db().delete(t.evalBatches);
    await db().delete(t.evalRuns);
    await db().delete(t.evalCases);
    await db().delete(t.evalDatasets);
  }

  const counts = async () => {
    const [b] = await db().select({ n: count() }).from(t.evalBatches);
    const [r] = await db().select({ n: count() }).from(t.evalRuns);
    const [i] = await db().select({ n: count() }).from(t.evalBatchItems);
    return { batches: b!.n, runs: r!.n, items: i!.n };
  };

  const currentBatch = async () => {
    const res = await app.inject({ method: 'GET', url: '/eval-batches/current' });
    expect(res.statusCode).toBe(200);
    return res.json() as Array<{ batch_id: string; status: string; items: Array<Record<string, unknown>> }>;
  };

  const [wsId] = [() => db().select().from(t.workspaces).then((r) => r[0]!.id)];

  /** Batch service on the app container; the runner is NOT scheduled (the batch stays as admitted). */
  const batchService = (extra: Record<string, unknown> = {}) => {
    const estimates = new EvalEstimateService(app.container);
    return new EvalBatchService(app.container, { estimator: estimates.forScope, schedule: noop, ...extra });
  };

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    app = await makeApp();
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });
  beforeEach(async () => {
    await db().update(t.skills).set({ enabled: true });
  });

  it('migration 0016: parity tables, columns and the one-active-batch index exist', async () => {
    const tables = await db().execute(
      sql`select table_name from information_schema.tables where table_name in ('eval_batches','eval_batch_items')`,
    );
    expect(tables.length).toBe(2);
    const cols = await db().execute(
      sql`select column_name from information_schema.columns where table_name = 'eval_runs' and column_name in ('arms','batch_id','host_agent_id','host_agent_name','estimated_cost_usd','estimated_duration_ms','skill_disabled_at_start','pairing')`,
    );
    expect(cols.length).toBe(8);
    const idx = await db().execute(
      sql`select indexdef from pg_indexes where indexname = 'eval_batches_one_active_per_ws'`,
    );
    expect(String(idx[0]?.indexdef)).toContain("status = 'active'");
  });

  it('paired skill run stores both arms; legacy single-arm rows read as single arm; renamed host keeps frozen name', async () => {
    const hostId = await newAgent('Frozen Host');
    const skillId = await newSkill();
    await link(hostId, skillId);
    await addCase('skills', skillId);
    await addCase('skills', skillId);
    const before = llm.calls.length;
    const run = await startSkillRun(skillId, hostId, { trials: 2 });
    // 2 cases x 2 trials x 2 arms = 8 model calls, exactly.
    expect(llm.calls.filter((c) => c.method === 'completeStructured').length - before).toBe(8);
    expect(run.arms).toBe(2);
    const arms = (run.results as Array<{ arm: string | null }>).map((r) => r.arm);
    expect(arms.filter((a) => a === 'with')).toHaveLength(4);
    expect(arms.filter((a) => a === 'without')).toHaveLength(4);
    expect(run.host_agent).toEqual({ id: hostId, name: 'Frozen Host' });

    // Renaming the host later does not change the frozen name.
    const rename = await app.inject({ method: 'PUT', url: `/agents/${hostId}`, payload: { name: 'Renamed Host' } });
    expect(rename.statusCode).toBe(200);
    const again = (await app.inject({ method: 'GET', url: `/eval-runs/${run.id}` })).json();
    expect(again.host_agent.name).toBe('Frozen Host');

    // Legacy row: a clone with arms=1 and results without an arm.
    const [src] = await db().select().from(t.evalRuns).where(eq(t.evalRuns.id, run.id));
    const { id: _id, ...rest } = src!;
    const [legacy] = await db()
      .insert(t.evalRuns)
      .values({ ...rest, arms: 1, pairing: null, hostAgentId: null, hostAgentName: null, startedAt: new Date(Date.now() - 86_400_000) })
      .returning();
    const withRows = await db()
      .select()
      .from(t.evalRunResults)
      .where(and(eq(t.evalRunResults.runId, run.id), eq(t.evalRunResults.arm, 'with')));
    await db()
      .insert(t.evalRunResults)
      .values(withRows.map(({ id: _rid, ...r }) => ({ ...r, runId: legacy!.id, arm: null })));
    const detail = (await app.inject({ method: 'GET', url: `/eval-runs/${legacy!.id}` })).json();
    // arm null = single-arm; no effects are derived for it.
    expect(detail.arms ?? 1).toBe(1);
    expect((detail.results as Array<{ arm: unknown }>).every((r) => r.arm == null)).toBe(true);
    expect(detail.pairing ?? null).toBeNull();
  });

  it('a partial run with one cost-less execution exposes the reported part as cost_partial (detail, compare, history)', async () => {
    const hostId = await newAgent('Cost Host');
    const skillId = await newSkill();
    await link(hostId, skillId);
    await addCase('skills', skillId);
    const first = await startSkillRun(skillId, hostId, { trials: 1 });
    const second = await startSkillRun(skillId, hostId, { trials: 1 });
    // second run: every execution costs 0.001 except one that timed out (no cost) -> run cost unknown
    await db().update(t.evalRunResults).set({ costUsd: 0.001 }).where(eq(t.evalRunResults.runId, second.id));
    const [one] = await db().select().from(t.evalRunResults).where(eq(t.evalRunResults.runId, second.id)).limit(1);
    await db().update(t.evalRunResults).set({ costUsd: null }).where(eq(t.evalRunResults.id, one!.id));
    await db().update(t.evalRuns).set({ costUsd: null, status: 'partial' }).where(eq(t.evalRuns.id, second.id));
    await db().update(t.evalRuns).set({ costUsd: 0.002 }).where(eq(t.evalRuns.id, first.id));

    const detail = (await app.inject({ method: 'GET', url: `/eval-runs/${second.id}` })).json();
    // 2 arms x 1 case = 2 executions: 1 reported 0.001, 1 reported nothing
    expect(detail.cost_usd).toBeNull();
    expect(detail.cost_partial).toEqual({ known_usd: 0.001, unknown_executions: 1 });

    const cmp = (await app.inject({ method: 'GET', url: `/eval-runs/compare?base=${first.id}&head=${second.id}` })).json();
    // compare uses the same run read: the full-cost run has no cost_partial, the partial one has it
    expect(cmp.base.cost_partial ?? null).toBeNull();
    expect(cmp.head.cost_partial).toEqual({ known_usd: 0.001, unknown_executions: 1 });

    const overview = (await app.inject({ method: 'GET', url: `/skills/${skillId}/eval-overview?days=all` })).json();
    const history = (Array.isArray(overview.history) ? overview.history : overview.history.items) as Array<Record<string, unknown>>;
    // the history list (summary projection, correlated subqueries) carries the same lower bound
    expect(history.find((r) => r.id === second.id)?.cost_partial).toEqual({ known_usd: 0.001, unknown_executions: 1 });
    expect(history.find((r) => r.id === first.id)?.cost_partial ?? null).toBeNull();
  });

  it('P-47: a paired skill run changes no review, finding, agent_run, skill or link row; disabled skill is allowed', async () => {
    const hostId = await newAgent();
    const skillId = await newSkill();
    await link(hostId, skillId);
    await addCase('skills', skillId);
    // Disabled skill: the run is still allowed and notes it.
    await db().update(t.skills).set({ enabled: false }).where(eq(t.skills.id, skillId));

    const snap = async () => ({
      reviews: await db().select().from(t.reviews),
      findings: await db().select().from(t.findings),
      agentRuns: await db().select().from(t.agentRuns),
      skills: await db().select().from(t.skills),
      skillVersions: await db().select().from(t.skillVersions),
      agentSkills: await db().select().from(t.agentSkills),
      agents: await db().select().from(t.agents),
    });
    const before = await snap();
    expect(before.reviews.length).toBeGreaterThan(0);
    expect(before.findings.length).toBeGreaterThan(0);
    expect(before.agentSkills.length).toBeGreaterThan(0);

    const run = await startSkillRun(skillId, hostId);
    expect(run.status).toBe('done');
    expect(run.skill_disabled_at_start).toBe(true);
    // Same values after the paired run (statistics on skills included).
    expect(await snap()).toEqual(before);
  });

  it('estimate writes nothing and never calls the model', async () => {
    const hostId = await newAgent();
    const skillId = await newSkill();
    await link(hostId, skillId);
    await addCase('skills', skillId);
    await addCase('agents', hostId);
    const rowsBefore = await counts();
    const callsBefore = llm.calls.length;
    const a = await app.inject({ method: 'GET', url: `/agents/${hostId}/eval-estimate?trials=2` });
    const s = await app.inject({ method: 'GET', url: `/skills/${skillId}/eval-estimate?trials=2&host_agent_id=${hostId}` });
    const plan = await app.inject({ method: 'GET', url: '/eval-run-all/plan' });
    expect([a.statusCode, s.statusCode, plan.statusCode]).toEqual([200, 200, 200]);
    // Skill: 1 case x 2 trials x 2 arms.
    expect(s.json().executions).toBe(4);
    expect(a.json().executions).toBe(2);
    expect(await counts()).toEqual(rowsBefore);
    expect(llm.calls.length).toBe(callsBefore);
  });

  it('cap race: a case added between plan and confirm pushes 500 -> 501 -> 422 and writes nothing', async () => {
    await wipeEval();
    const agents: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = await newAgent();
      await addCases(id, 100);
      agents.push(id);
    }
    const sixth = await newAgent();
    const plan = (await app.inject({ method: 'GET', url: '/eval-run-all/plan' })).json();
    expect(plan.totals.executions).toBe(500);
    await addCase('agents', sixth);
    const before = await counts();
    const res = await app.inject({ method: 'POST', url: '/eval-run-all', payload: { confirm: true } });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('too_many_executions');
    // No batch, no run, no item.
    expect(await counts()).toEqual(before);
    expect(before).toEqual({ batches: 0, runs: 0, items: 0 });
    await wipeEval();
  }, 180_000);

  it('two EvalBatchService instances confirm concurrently -> one 202 result and one 409', async () => {
    await wipeEval();
    const id = await newAgent();
    await addCase('agents', id);
    const ws = await wsId();
    const results = await Promise.allSettled([batchService().confirm(ws), batchService().confirm(ws)]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const bad = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(bad).toHaveLength(1);
    expect(bad[0]!.reason).toBeInstanceOf(AppError);
    expect((bad[0]!.reason as AppError).statusCode).toBe(409);
    expect((bad[0]!.reason as AppError).code).toBe('batch_active');
    const [b] = await db().select({ n: count() }).from(t.evalBatches);
    expect(b!.n).toBe(1);
    await wipeEval();
  });

  it('manual start racing admission -> that owner skipped run_active, the others queued', async () => {
    await wipeEval();
    const winner = await newAgent();
    const other = await newAgent();
    await addCase('agents', winner);
    await addCase('agents', other);
    const ws = await wsId();
    const real = new EvalRunService(app.container, {});
    // A manual start commits for `winner` after the batch froze its inputs, before the insert.
    const runs = {
      prepareRun: async (...args: Parameters<EvalRunService['prepareRun']>) => {
        const prepared = await real.prepareRun(...args);
        if (args[2].id === winner) {
          await db().insert(t.evalRuns).values({
            workspaceId: ws,
            ownerKind: 'agent',
            ownerId: winner,
            agentId: winner,
            status: 'queued',
            scope: 'full',
            datasetVersion: 1,
          });
        }
        return prepared;
      },
      createQueued: real.createQueued.bind(real),
      execute: real.execute.bind(real),
    };
    const out = await batchService({ runs }).confirm(ws);
    const byOwner = new Map(out.rows.map((r) => [r.owner_id, r]));
    expect(byOwner.get(winner)).toMatchObject({ outcome: 'skipped', reason: 'run_active' });
    expect(byOwner.get(other)).toMatchObject({ outcome: 'queued' });
    await wipeEval();
  });

  it('reload mid-batch shows queued/skipped/error items; confirm -> reap -> current is interrupted with all items', async () => {
    await wipeEval();
    const good = await newAgent();
    const broken = await newAgent();
    await newAgent(); // no cases -> skipped no_active_cases
    await addCase('agents', good);
    await addCase('agents', broken);
    const ws = await wsId();
    const real = new EvalRunService(app.container, {});
    const runs = {
      prepareRun: async (...args: Parameters<EvalRunService['prepareRun']>) => {
        if (args[2].id === broken) throw new Error('boom while freezing');
        return real.prepareRun(...args);
      },
      createQueued: real.createQueued.bind(real),
      execute: real.execute.bind(real),
    };
    const out = await batchService({ runs }).confirm(ws);

    // "Reload": a fresh GET returns the active batch with every item.
    const [live] = await currentBatch();
    expect(live!.batch_id).toBe(out.batch_id);
    expect(live!.status).toBe('active');
    const outcomes = new Set(live!.items.map((i) => i.outcome));
    expect(outcomes).toEqual(new Set(['queued', 'skipped', 'error']));
    const itemCount = live!.items.length;

    // Restart: the reaper fails the queued runs and interrupts the batch.
    await new EvalRunService(app.container, {}).reapInterrupted();
    const [after] = await currentBatch();
    expect(after!.batch_id).toBe(out.batch_id);
    expect(after!.status).toBe('interrupted');
    expect(after!.items).toHaveLength(itemCount);
    const got = await app.inject({ method: 'GET', url: `/eval-batches/${out.batch_id}` });
    expect(got.statusCode).toBe(200);
    await wipeEval();
  });

  it('plan for 50 owners completes (timing logged, not asserted)', async () => {
    await wipeEval();
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) ids.push(await newAgent());
    await Promise.all(ids.map((id) => addCase('agents', id)));
    const started = Date.now();
    const res = await app.inject({ method: 'GET', url: '/eval-run-all/plan' });
    // eslint-disable-next-line no-console
    console.info(`[eval-parity] plan for >=50 owners took ${Date.now() - started} ms`);
    expect(res.statusCode).toBe(200);
    expect(res.json().totals.owners_to_start).toBeGreaterThanOrEqual(50);
    await wipeEval();
  }, 120_000);
});
