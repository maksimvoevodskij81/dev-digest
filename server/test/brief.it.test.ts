import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { resetBriefInFlight } from '../src/modules/brief/service.js';
import { NO_FILES_MESSAGE } from '../src/modules/brief/constants.js';
import type { PrBriefResponse } from '@devdigest/shared/contracts/brief-api.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[brief] Docker not available - skipping integration tests.');
}

const PATCH = '@@ -1,2 +1,3 @@ fn\n a\n+b\n c\n';
const GOOD = {
  summary: 'Adds a thing.',
  risks: [{ kind: 'logic', severity: 'medium', title: 'T', explanation: 'E', file_refs: ['src/a.ts'] }],
  review_focus: [{ file: 'src/a.ts', line: 2, reason: 'look' }],
};

type App = Awaited<ReturnType<typeof buildApp>>;

interface Fixture {
  pg: PgFixture;
  prId: string;
  emptyPrId: string;
  workspaceId: string;
}

async function seedPrs(pg: PgFixture): Promise<Fixture> {
  const db = pg.handle.db;
  const { workspaceId } = await seed(db);
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name: 'brief', fullName: 'acme/brief' })
    .returning();
  const mk = async (number: number) =>
    (
      await db
        .insert(t.pullRequests)
        .values({
          workspaceId,
          repoId: repo!.id,
          number,
          title: `pr ${number}`,
          author: 'a',
          branch: 'b',
          base: 'main',
          headSha: `sha-${number}-1`,
        })
        .returning()
    )[0]!.id;
  const prId = await mk(1);
  const emptyPrId = await mk(2);
  await db.insert(t.prFiles).values({ prId, path: 'src/a.ts', additions: 1, deletions: 0, patch: PATCH });
  return { pg, prId, emptyPrId, workspaceId };
}

d('brief routes (Postgres)', () => {
  let pg: PgFixture;
  let app: App;
  let fx: Fixture;
  let mock: MockLLMProvider;

  beforeAll(async () => {
    pg = await startPg();
    fx = await seedPrs(pg);
    mock = new MockLLMProvider('openai', { structuredSequence: [GOOD] });
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({ config, db: pg.handle.db, overrides: { llm: { openai: mock } } });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const structuredCalls = () => mock.calls.filter((c) => c.method === 'completeStructured').length;
  const get = (id: string) => app.inject({ method: 'GET', url: `/pulls/${id}/brief` });
  const post = (id: string) => app.inject({ method: 'POST', url: `/pulls/${id}/brief` });

  it('GET with nothing cached -> brief null, no model call', async () => {
    const res = await get(fx.prId);
    expect(res.statusCode).toBe(200);
    const body = res.json() as PrBriefResponse;
    expect(body.brief).toBeNull();
    expect(body.stale).toBe(false);
    expect(structuredCalls()).toBe(0);
  });

  it('POST generates (1 call); GET returns the same brief, not stale, no new call', async () => {
    const res = await post(fx.prId);
    expect(res.statusCode).toBe(200);
    const created = res.json() as PrBriefResponse;
    expect(created.brief?.summary).toBe('Adds a thing.');
    expect(structuredCalls()).toBe(1);

    const again = (await get(fx.prId)).json() as PrBriefResponse;
    expect(again.brief).toEqual(created.brief);
    expect(again.stale).toBe(false);
    expect(structuredCalls()).toBe(1);
  });

  it('after the head SHA changes, GET -> stale true, no call', async () => {
    await pg.handle.db
      .update(t.pullRequests)
      .set({ headSha: 'sha-1-2' })
      .where(eq(t.pullRequests.id, fx.prId));
    const body = (await get(fx.prId)).json() as PrBriefResponse;
    expect(body.stale).toBe(true);
    expect(body.brief).not.toBeNull();
    expect(body.current_head_sha).toBe('sha-1-2');
    expect(structuredCalls()).toBe(1);
  });

  it('another workspace -> 404 on both', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const otherApp = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        llm: { openai: mock },
        auth: {
          currentUser: async () => ({ id: 'u-other' }),
          currentWorkspace: async () => ({ id: other!.id }),
        } as never,
      },
    });
    try {
      const before = structuredCalls();
      expect((await otherApp.inject({ method: 'GET', url: `/pulls/${fx.prId}/brief` })).statusCode).toBe(404);
      expect((await otherApp.inject({ method: 'POST', url: `/pulls/${fx.prId}/brief` })).statusCode).toBe(404);
      expect(structuredCalls()).toBe(before);
    } finally {
      await otherApp.close();
    }
  });

  it('PR without pr_files -> POST 422 with the AC-47 text', async () => {
    const res = await post(fx.emptyPrId);
    expect(res.statusCode).toBe(422);
    expect(JSON.stringify(res.json())).toContain(NO_FILES_MESSAGE);
  });
});

d('brief routes rate limit (Postgres, limiter on)', () => {
  let pg: PgFixture;
  let app: App;
  let fx: Fixture;
  let mock: MockLLMProvider;

  beforeAll(async () => {
    pg = await startPg();
    fx = await seedPrs(pg);
    // Same GOOD output for every call: a long scripted list is not needed, one item per call.
    mock = new MockLLMProvider('openai', { structuredSequence: [GOOD] });
    // The global rate-limit plugin is off under NODE_ENV=test (src/app.ts), so run as development.
    const config = loadConfig({ ...process.env, NODE_ENV: 'development', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);
    app = await buildApp({ config, db: pg.handle.db, overrides: { llm: { openai: mock } } });
    await app.ready();
  });
  beforeEach(() => resetBriefInFlight());
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const post = (remoteAddress: string) =>
    app.inject({ method: 'POST', url: `/pulls/${fx.prId}/brief`, remoteAddress });
  const calls = () => mock.calls.filter((c) => c.method === 'completeStructured').length;

  it('10 valid POSTs -> 200, the 11th -> 429 without a model call; another client -> 200', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await post('10.0.0.1');
      expect(res.statusCode).toBe(200);
    }
    expect(calls()).toBe(10);
    expect((await post('10.0.0.1')).statusCode).toBe(429);
    expect(calls()).toBe(10);
    expect((await post('10.0.0.2')).statusCode).toBe(200);
    expect(calls()).toBe(11);
  });
});
