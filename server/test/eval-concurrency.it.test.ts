import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, count } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { MAX_CASES_PER_OWNER } from '../src/modules/eval/constants.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[eval-concurrency] Docker not available — skipping integration tests.');
}

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

const caseBody = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  diff: DIFF,
  pr_meta: { title: 't', body: '' },
  expected: {
    strict: false,
    expectations: [
      { id: 'e1', kind: 'must_find', file: 'src/config.ts', start_line: 11, end_line: 11, severity: null, category: null, note: null },
    ],
  },
  notes: null,
  ...extra,
});

/** A slow model so a run stays `running` long enough for the 409 race to be observable. */
function slowLlm() {
  const mock = new MockLLMProvider('openai', {
    structured: { verdict: 'comment', summary: 's', score: 90, findings: [] },
  });
  const orig = mock.completeStructured.bind(mock);
  mock.completeStructured = (async (req: never) => {
    await new Promise((r) => setTimeout(r, 300));
    return orig(req);
  }) as typeof mock.completeStructured;
  return mock;
}

d('eval concurrency (Postgres)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof makeApp>>;
  const db = () => pg.handle.db;
  let seq = 0;

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient(), llm: { openai: slowLlm() } },
    });
  }

  async function newAgent() {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `Conc Agent ${seq++}`, provider: 'openai', model: 'gpt-4o-mini', system_prompt: 'Review.' },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  const post = (agentId: string, name: string, extra: Record<string, unknown> = {}) =>
    app.inject({ method: 'POST', url: `/agents/${agentId}/eval-cases`, payload: caseBody(name, extra) });

  async function settle(agentId: string) {
    for (let i = 0; i < 400; i++) {
      const rows = await db().select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId));
      if (rows.every((r) => r.status !== 'queued' && r.status !== 'running')) return rows;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('runs did not settle');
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

  it('two concurrent starts -> one 202 and one 409 with the active run id', async () => {
    const agentId = await newAgent();
    expect((await post(agentId, 'c1')).statusCode).toBe(201);
    const [a, b] = await Promise.all([
      app.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs`, payload: {} }),
      app.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs`, payload: {} }),
    ]);
    // Only the named active-run index maps to 409.
    expect([a.statusCode, b.statusCode].sort()).toEqual([202, 409]);
    const accepted = a.statusCode === 202 ? a : b;
    const conflict = a.statusCode === 409 ? a : b;
    expect(conflict.json().error.code).toBe('conflict');
    expect(JSON.stringify(conflict.json())).toContain(accepted.json().id);
    const rows = await settle(agentId);
    expect(rows).toHaveLength(1);
  });

  it('case writes racing run starts: snapshot is all-before or all-after, version matches', async () => {
    for (let round = 0; round < 3; round++) {
      const agentId = await newAgent();
      expect((await post(agentId, 'seed-a')).statusCode).toBe(201);
      expect((await post(agentId, 'seed-b')).statusCode).toBe(201);
      const [run, created] = await Promise.all([
        app.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs`, payload: {} }),
        post(agentId, 'racer'),
      ]);
      expect(run.statusCode).toBe(202);
      expect(created.statusCode).toBe(201);
      const rows = await settle(agentId);
      const row = rows[0]!;
      const frozen = row.frozenCases as Array<{ name: string }>;
      // Either the run saw 2 cases at dataset v2, or all 3 at v3. Never a mix.
      expect([
        [2, 2],
        [3, 3],
      ]).toContainEqual([frozen.length, row.datasetVersion]);
      if (frozen.length === 3) expect(frozen.map((c) => c.name)).toContain('racer');
    }
  });

  it('double confirm of a draft bumps the dataset version once', async () => {
    const agentId = await newAgent();
    const draft = await post(agentId, 'draft-1', { confirm: false });
    expect(draft.statusCode).toBe(201);
    const id = draft.json().id as string;
    const version = async () => {
      const [row] = await db().select().from(t.evalDatasets).where(eq(t.evalDatasets.agentId, agentId));
      return row?.version ?? 0;
    };
    const before = await version();
    const [x, y] = await Promise.all([
      app.inject({ method: 'POST', url: `/eval-cases/${id}/confirm` }),
      app.inject({ method: 'POST', url: `/eval-cases/${id}/confirm` }),
    ]);
    expect([x.statusCode, y.statusCode]).toEqual([200, 200]);
    const [row] = await db().select().from(t.evalCases).where(eq(t.evalCases.id, id));
    // Draft -> active exactly once; a second confirm is a no-op.
    expect(row!.status).toBe('active');
    const after = await version();
    expect(after - before).toBeLessThanOrEqual(1);
    const third = await app.inject({ method: 'POST', url: `/eval-cases/${id}/confirm` });
    expect(third.statusCode).toBe(200);
    expect(await version()).toBe(after);
  });

  it('concurrent creates at the cap leave exactly MAX_CASES_PER_OWNER rows', async () => {
    const agentId = await newAgent();
    const results = await Promise.all(
      Array.from({ length: MAX_CASES_PER_OWNER + 8 }, (_, i) => post(agentId, `cap-${i}`)),
    );
    const created = results.filter((r) => r.statusCode === 201).length;
    const [n] = await db().select({ n: count() }).from(t.evalCases).where(eq(t.evalCases.agentId, agentId));
    expect(n!.n).toBe(MAX_CASES_PER_OWNER);
    expect(created).toBe(MAX_CASES_PER_OWNER);
    expect(results.filter((r) => r.statusCode !== 201).every((r) => r.statusCode === 422)).toBe(true);
  }, 120_000);
});
