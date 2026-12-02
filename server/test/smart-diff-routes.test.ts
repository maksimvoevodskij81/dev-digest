import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/** No-DB route smoke: params are validated before any service/DB access. */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

describe('smart-diff routes (no DB)', () => {
  it('GET /pulls/:id/smart-diff rejects a non-uuid id with 422 validation_error', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/smart-diff' });
      // Protects route registration + IdParams validation (a missing route would be 404).
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    } finally {
      await app.close();
    }
  });
});
