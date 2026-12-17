import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

const REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 90, findings: [] };

let seq = 0;
async function setupPr(db: PgFixture['handle']['db'], workspaceId: string, withFiles = true) {
  const name = `multi-${seq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 1,
      title: 'T',
      author: 'a',
      branch: 'f',
      base: 'main',
      headSha: 'abc',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
      body: '',
    })
    .returning();
  if (withFiles) {
    await db.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'src/config.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
    });
  }
  return pr!;
}

d('multi-agent review start (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const buildTestApp = () =>
    buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        // No real keys: without this the intent step calls GitHub and OpenRouter for real.
        secrets: new MockSecretsProvider(),
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: { openai: new MockLLMProvider('openai', { structured: REVIEW }) },
      },
    });

  async function mkAgent(app: Awaited<ReturnType<typeof buildTestApp>>, name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'p' },
    });
    return res.json().id as string;
  }

  const counts = async () => ({
    multi: (await pg.handle.db.select().from(t.multiAgentRuns)).length,
    runs: (await pg.handle.db.select().from(t.agentRuns)).length,
  });

  it('agent_ids starts one multi-run with linked runs', async () => {
    const app = await buildTestApp();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const ids = [await mkAgent(app, 'A'), await mkAgent(app, 'B'), await mkAgent(app, 'C')];
    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agent_ids: ids } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.multi_run_id).toBeTruthy();
    expect(body.runs).toHaveLength(3);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 3 });

    const multi = await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, pr.id));
    expect(multi).toHaveLength(1);
    expect(multi[0]!.agentIds).toEqual(ids);
    const runs = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    expect(runs).toHaveLength(3);
    expect(runs.every((r) => r.multiAgentRunId === body.multi_run_id)).toBe(true);
    await app.close();
  });

  it('single agent and all:true leave the link null', async () => {
    const app = await buildTestApp();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const id = await mkAgent(app, 'Solo');
    const one = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: id } });
    expect(one.json().multi_run_id).toBeUndefined();
    const all = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } });
    expect(all.json().multi_run_id).toBeUndefined();
    const n = all.json().runs.length + 1;
    await waitForPrRuns(pg.handle.db, pr.id, { expected: n });
    const runs = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    expect(runs.every((r) => r.multiAgentRunId === null)).toBe(true);
    await app.close();
  });

  it('rejects bad selections with 422 and writes nothing', async () => {
    const app = await buildTestApp();
    const pr = await setupPr(pg.handle.db, workspaceId);
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [foreign] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId: other!.id, name: 'F', provider: 'openai', model: 'm', systemPrompt: 'p' })
      .returning();
    const six = await Promise.all(['1', '2', '3', '4', '5', '6'].map((n) => mkAgent(app, `six${n}`)));
    const before = await counts();
    for (const agent_ids of [[], six, [foreign!.id]]) {
      const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agent_ids } });
      expect(res.statusCode).toBe(422);
    }
    expect(await counts()).toEqual(before);
    await app.close();
  });

  it('PR without pr_files -> 422 diff_not_loaded, nothing written', async () => {
    const app = await buildTestApp();
    const pr = await setupPr(pg.handle.db, workspaceId, false);
    const id = await mkAgent(app, 'NoDiff');
    const before = await counts();
    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agent_ids: [id] } });
    expect(res.statusCode).toBe(422);
    expect(JSON.stringify(res.json())).toContain('diff_not_loaded');
    expect(await counts()).toEqual(before);
    await app.close();
  });
});
