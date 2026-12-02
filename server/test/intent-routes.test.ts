import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/** No-DB route smoke: params are validated before any service/DB access. */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

describe('intent routes (no DB)', () => {
  it('GET /pulls/:id/intent rejects a non-uuid id with 422 validation_error', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/intent' });
      // Protects the route registration + IdParams validation (route exists, envelope is 422).
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    } finally {
      await app.close();
    }
  });

  it('POST /pulls/:id/intent/recompute rejects a non-uuid id with 422 validation_error', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'POST', url: '/pulls/not-a-uuid/intent/recompute' });
      // Protects the recompute route registration + params validation.
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    } finally {
      await app.close();
    }
  });
});
