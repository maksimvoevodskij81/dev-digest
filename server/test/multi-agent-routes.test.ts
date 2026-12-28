import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/** No-DB route smoke: params are validated before any service/DB access. */
// Closed port: a route that reads the DB first fails here too, not only in CI.
const config = loadConfig({
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x',
} as NodeJS.ProcessEnv);

describe('multi-agent routes (no DB)', () => {
  it.each([
    '/multi-runs/not-a-uuid',
    '/multi-runs/not-a-uuid/findings',
    '/pulls/not-a-uuid/multi-runs/latest',
    '/pulls/not-a-uuid/finding-groups',
    '/multi-runs/estimate',
    '/multi-runs/estimate?agent_ids=nope',
  ])('GET %s -> 422 validation_error (route exists, input checked first)', async (url) => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    } finally {
      await app.close();
    }
  });
});
