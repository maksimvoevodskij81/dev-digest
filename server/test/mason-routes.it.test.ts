import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockMasonCli, MockSecretsProvider } from '../src/adapters/mocks.js';
import { NotFoundError } from '../src/platform/errors.js';
import { epicBoard } from './helpers/epic-board.js';
import { MasonCliError } from '../src/platform/mason-errors.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const tokens = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };
const status = {
  tickets: [{ key: 'ABC-1', kind: 'feature', stage: 'build', park: null, openItems: 1, tokens, costUsd: 0.5 }],
  skipped: [],
};
const inbox = {
  items: [{ id: 'ABC-1-1', ticket: 'ABC-1', kind: 'question', title: 'Q', createdAt: '2026-12-01T10:00:00Z' }],
};
const explain = {
  schema: 'explain.v1', key: 'ABC-1', kind: 'feature', stage: 'build', stages: ['build'], park: null,
  children: [], decidedNotHandled: [], tokens, traps: [], next: null,
  open: [{ id: 'ABC-1-1', kind: 'question', child: null, title: 'Q', createdAt: '2026-12-01T10:00:00Z', files: ['a.ts'], choices: ['y'], depth: 'deep' }],
};

d('mason routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const appWith = (masonCli: MockMasonCli) =>
    buildApp({ config: config(), db: pg.handle.db, overrides: { masonCli, secrets: new MockSecretsProvider() } });

  it('the three GET routes return 200 with the contract shape', async () => {
    const app = await appWith(new MockMasonCli({ status, inbox, explain: { 'ABC-1': explain } }));
    try {
      const board = await app.inject({ method: 'GET', url: '/mason/board' });
      // board shape
      expect(board.statusCode).toBe(200);
      expect(board.json().tickets[0].key).toBe('ABC-1');
      const t = await app.inject({ method: 'GET', url: '/mason/tickets/ABC-1' });
      // ticket shape
      expect(t.statusCode).toBe(200);
      expect(t.json().schema).toBe('explain.v1');
      const i = await app.inject({ method: 'GET', url: '/mason/inbox' });
      // inbox item merged with explain data
      expect(i.statusCode).toBe(200);
      expect(i.json().items[0]).toMatchObject({ id: 'ABC-1-1', files: ['a.ts'], depth: 'deep' });
    } finally {
      await app.close();
    }
  });

  it('GET /mason/epics/:key -> 200 with the board, 404 for an unknown Epic', async () => {
    const cli = new MockMasonCli({ board: { 'ABC-100': epicBoard, 'ABC-9': new NotFoundError('Epic not found') } });
    const app = await appWith(cli);
    try {
      const ok = await app.inject({ method: 'GET', url: '/mason/epics/ABC-100' });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().cards).toHaveLength(6);
      const missing = await app.inject({ method: 'GET', url: '/mason/epics/ABC-9' });
      expect(missing.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('two calls within 10 s make one CLI call (one service per plugin)', async () => {
    const cli = new MockMasonCli({ status });
    const app = await appWith(cli);
    try {
      await app.inject({ method: 'GET', url: '/mason/board' });
      await app.inject({ method: 'GET', url: '/mason/board' });
      // the second request is served from the shared cache
      expect(cli.calls).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it('POST test: off, then started with the note, busy, cancelled', async () => {
    const cli = new MockMasonCli();
    const app = await appWith(cli);
    const test = (payload: object) => app.inject({ method: 'POST', url: '/mason/tickets/ABC-1/test', payload });
    try {
      const off = await test({ child: 'c1' });
      expect(off.json().error.code).toBe('MASON_WRITES_DISABLED');
      expect(cli.writes).toEqual([]);
      await app.inject({ method: 'PUT', url: '/settings', payload: { mason_writes_enabled: true } });
      const started = await test({ child: 'c1', note: '  the second click ' });
      expect(started.statusCode).toBe(200);
      expect(started.json().job).toMatchObject({ key: 'ABC-1', kind: 'test', child: 'c1', state: 'running' });
      expect(cli.writes).toEqual(['test ABC-1 c1 --note the second click']);
      // one job per ticket
      const second = await test({ child: 'c2' });
      expect(second.statusCode).toBe(409);
      expect(second.json().error.code).toBe('MASON_BUSY');
      const runs = await app.inject({ method: 'GET', url: '/mason/runs' });
      expect(runs.json().jobs).toMatchObject([{ kind: 'test', state: 'running' }]);
      const cancelled = await app.inject({ method: 'POST', url: '/mason/tickets/ABC-1/cancel' });
      expect(cancelled.json().jobs).toMatchObject([{ kind: 'test', state: 'cancelled' }]);
      await new Promise((r) => setTimeout(r, 0));
      expect((await test({ child: 'c2' })).statusCode).toBe(200);
      expect(cli.writes).toEqual(['test ABC-1 c1 --note the second click', 'test ABC-1 c2']);
    } finally {
      await app.close();
    }
  });

  it('MASON_NOT_INSTALLED -> 503 with only cliPath in details', async () => {
    const cli = new MockMasonCli({
      status: new MasonCliError('MASON_NOT_INSTALLED', 'not found', { cliPath: '/x/flow-engine' }),
    });
    const app = await appWith(cli);
    try {
      const res = await app.inject({ method: 'GET', url: '/mason/board' });
      // status and body from the error table
      expect(res.statusCode).toBe(503);
      expect(res.json().error.code).toBe('MASON_NOT_INSTALLED');
      expect(res.json().error.details).toEqual({ cliPath: '/x/flow-engine' });
    } finally {
      await app.close();
    }
  });
});
