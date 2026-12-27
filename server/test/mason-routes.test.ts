import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/** No-DB route smoke: params are validated before any service/DB access. */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

describe('mason routes (no DB)', () => {
  it('GET /mason/tickets/abc -> 422 validation_error', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'GET', url: '/mason/tickets/abc' });
      // lower-case key fails MASON_KEY_RE before any service access
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    } finally {
      await app.close();
    }
  });

  it('GET /mason/epics/abc -> 422 validation_error', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'GET', url: '/mason/epics/abc' });
      expect(res.statusCode).toBe(422);
    } finally {
      await app.close();
    }
  });

  it.each([
    ['POST', '/mason/board'],
    ['POST', '/mason/tickets/ABC-1'],
    ['PUT', '/mason/inbox'],
    ['POST', '/mason/epics/ABC-100'],
  ])('%s %s -> 404 (no write routes)', async (method, url) => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: method as 'POST' | 'PUT', url });
      // AC-8: only GET exists
      expect(res.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
