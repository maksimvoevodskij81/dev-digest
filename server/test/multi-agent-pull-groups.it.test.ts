import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import type { PullFindingGroups } from '@devdigest/shared/contracts/multi-agent.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

type App = Awaited<ReturnType<typeof buildApp>>;
const T0 = Date.parse('2026-12-28T10:00:00Z');
const at = (ms: number) => new Date(T0 + ms);
const TITLE = 'Token logged in plain text';

d('GET /pulls/:id/finding-groups (Postgres)', () => {
  let pg: PgFixture;
  let app: App;
  let prId: string;
  let aloneId: string;
  let ws: string;
  let agent: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    ws = (await seed(db)).workspaceId;
    app = await buildApp({ config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv), db });
    await app.ready();
    const [repo] = await db.insert(t.repos).values({ workspaceId: ws, owner: 'a', name: 'r', fullName: 'a/r' }).returning();
    const mkPr = async (number: number) =>
      (await db.insert(t.pullRequests).values({
        workspaceId: ws, repoId: repo!.id, number, title: 'p', author: 'a', branch: 'b', base: 'main', headSha: 's',
      }).returning())[0]!.id;
    prId = await mkPr(1);
    aloneId = await mkPr(2);
    const mkAgent = async (name: string) =>
      (await db.insert(t.agents).values({ workspaceId: ws, name, provider: 'openai', model: 'm', systemPrompt: 'p' }).returning())[0]!.id;
    agent = await mkAgent('Sec');
    const mkReview = async (pr: string, o: { agentId?: string; source?: string; createdAt: Date }, titles: string[], extra: Record<string, unknown> = {}) => {
      const [rv] = await db.insert(t.reviews).values({ workspaceId: ws, prId: pr, agentId: o.agentId ?? null, kind: 'review', source: o.source ?? 'devdigest', createdAt: o.createdAt }).returning();
      await db.insert(t.findings).values(
        titles.map((title) => ({
          reviewId: rv!.id, file: 'src/a.ts', startLine: 3, endLine: 6, severity: 'WARNING', category: 'bug',
          title, rationale: `${title}.`, confidence: 0.9, ...extra,
        })),
      );
    };
    // an OLD agent review that agrees with Copilot, and a NEWER one that does not: only the newer counts
    await mkReview(prId, { agentId: agent, createdAt: at(0) }, [TITLE]);
    await mkReview(prId, { agentId: agent, createdAt: at(1000) }, ['Unrelated naming remark']);
    await mkReview(prId, { source: 'copilot', createdAt: at(500) }, ['Check this'], {
      category: 'external', source: 'copilot', author: 'bot', rationale: 'The token is logged in plain text here.',
    });
    // two findings of ONE agent on the same problem: not a group
    await mkReview(aloneId, { agentId: agent, createdAt: at(0) }, [TITLE, TITLE]);
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  it('newest review per agent only: an older agreeing review gives no group', async () => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/finding-groups` });
    expect(res.statusCode).toBe(200);
    expect((res.json() as PullFindingGroups).groups).toEqual([]);
  });

  it('one reporter alone gives no group', async () => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${aloneId}/finding-groups` });
    expect((res.json() as PullFindingGroups).groups).toEqual([]);
  });

  it('agent and Copilot on the same problem -> one group (newest review now agrees)', async () => {
    const db = pg.handle.db;
    const [rv] = await db.insert(t.reviews).values({ workspaceId: ws, prId, agentId: agent, kind: 'review', createdAt: at(2000) }).returning();
    await db.insert(t.findings).values({
      reviewId: rv!.id, file: 'src/a.ts', startLine: 4, endLine: 4, severity: 'CRITICAL', category: 'security',
      title: TITLE, rationale: 'Secrets leak into logs.', confidence: 0.9,
    });
    const { groups } = (await app.inject({ method: 'GET', url: `/pulls/${prId}/finding-groups` })).json() as PullFindingGroups;
    expect(groups).toHaveLength(1);
    expect(groups[0]!.reporters).toEqual([{ source: 'copilot', name: 'bot' }, { source: 'devdigest', name: 'Sec' }]) // order of the findings: lines, then id;
    expect(groups[0]!.finding_ids).toHaveLength(2);
  });

  it('unknown pull and other workspace -> 404', async () => {
    expect((await app.inject({ method: 'GET', url: '/pulls/00000000-0000-0000-0000-000000000000/finding-groups' })).statusCode).toBe(404);
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const otherApp = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { auth: { currentUser: async () => ({ id: 'u2' }), currentWorkspace: async () => ({ id: other!.id }) } as never },
    });
    try {
      expect((await otherApp.inject({ method: 'GET', url: `/pulls/${prId}/finding-groups` })).statusCode).toBe(404);
    } finally {
      await otherApp.close();
    }
  });
});
