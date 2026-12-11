import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/** No-DB route smoke: params are validated before any service/DB access. */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

describe('brief routes (no DB)', () => {
  for (const method of ['GET', 'POST'] as const) {
    it(`${method} /pulls/not-a-uuid/brief -> 422 validation_error`, async () => {
      const app = await buildApp({ config });
      try {
        const res = await app.inject({ method, url: '/pulls/not-a-uuid/brief' });
        // Protects route registration + IdParams validation (a missing route would be 404).
        expect(res.statusCode).toBe(422);
        expect(res.json().error.code).toBe('validation_error');
      } finally {
        await app.close();
      }
    });
  }
});
