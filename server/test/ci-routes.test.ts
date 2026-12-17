import { describe, it, expect, vi, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

// Refresh needs a DB and GitHub; the route test only checks the HTTP edge.
vi.mock('../src/modules/ci/ingest-service.js', () => ({
  CiIngestService: class {
    refresh = async () => ({ ingested: 0, duplicates: 0, rejected: [] });
    listRuns = async () => ({ items: [], next_cursor: null });
    getRun = async () => ({});
  },
}));

vi.mock('../src/modules/ci/installations-repository.js', () => ({
  CiInstallationsRepository: class {
    getWorkspaceRepo = async () => ({ owner: 'a', name: 'b', fullName: 'a/b' });
  },
}));

const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const ID = '00000000-0000-4000-8000-000000000001';
const KNOWN = '00000000-0000-4000-8000-000000000002';
let app: FastifyInstance;

async function build() {
  app = await buildApp({
    config,
    overrides: {
      auth: {
        currentUser: async () => ({ id: 'u', email: 'u@x', name: 'u' }),
        currentWorkspace: async () => ({ id: 'w', name: 'w' }),
      },
    },
  });
  // No DB: only KNOWN exists.
  (app.container as unknown as { _agentsRepo: unknown })._agentsRepo = { getById: async (_w: string, id: string) => (id === KNOWN ? { id } : undefined) };
  return app;
}

afterEach(async () => {
  await app.close();
});

describe('ci routes (no DB)', () => {
  it('unknown agent -> 404 on preview, export and installations', async () => {
    await build();
    for (const [method, url] of [
      ['POST', `/agents/${ID}/ci/preview`],
      ['POST', `/agents/${ID}/ci/export`],
      ['GET', `/agents/${ID}/ci/installations`],
    ] as const) {
      const res = await app.inject({ method, url, payload: method === 'POST' ? { repo: 'acme/repo' } : undefined });
      // The agent is looked up first, before any DB or GitHub call.
      expect(res.statusCode, url).toBe(404);
    }
  });

  it('target circle (known agent and repo) -> 422', async () => {
    await build();
    const res = await app.inject({ method: 'POST', url: `/agents/${KNOWN}/ci/preview`, payload: { repo: 'a/b', target: 'circle' } });
    expect(res.statusCode).toBe(422);
  });

  it('empty triggers -> 422', async () => {
    await build();
    const res = await app.inject({ method: 'POST', url: `/agents/${ID}/ci/export`, payload: { repo: 'a/b', triggers: [] } });
    expect(res.statusCode).toBe(422);
  });

  it('bad agent id -> 422', async () => {
    await build();
    const res = await app.inject({ method: 'GET', url: '/agents/nope/ci/installations' });
    expect(res.statusCode).toBe(422);
  });

  it('GET /ci/runs?limit=51 -> 422, limit=50 -> 200', async () => {
    await build();
    expect((await app.inject({ method: 'GET', url: '/ci/runs?limit=51' })).statusCode).toBe(422);
    expect((await app.inject({ method: 'GET', url: '/ci/runs?limit=50' })).statusCode).toBe(200);
  });

  it('POST /ci/runs/refresh without a body -> 200', async () => {
    await build();
    const res = await app.inject({ method: 'POST', url: '/ci/runs/refresh' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ingested: 0, duplicates: 0, rejected: [] });
  });

  it('accepts a 65,536-char workflow_text full of JSON-escaped chars (over 128 KB on the wire)', async () => {
    await build();
    const res = await app.inject({
      method: 'POST',
      url: `/agents/${ID}/ci/export`,
      payload: { repo: 'a/b', workflow_text: '\u0001'.repeat(65_536) },
    });
    // 6 bytes per char = 393 KB; reaching the 404 means the body limit let it through.
    expect(res.statusCode).toBe(404);
  });
});
