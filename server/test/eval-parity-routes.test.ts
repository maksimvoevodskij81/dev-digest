import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/**
 * No-DB route smoke for the eval-parity routes. Every request below must be rejected at the edge
 * (422) BEFORE any service runs: with no database a service call would fail with another status.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const BAD = 'not-a-uuid';
const OK = '00000000-0000-4000-8000-000000000001';

async function call(req: Parameters<Awaited<ReturnType<typeof buildApp>>['inject']>[0]) {
  const app = await buildApp({ config });
  try {
    return await app.inject(req);
  } finally {
    await app.close();
  }
}

describe('eval parity routes (no DB)', () => {
  it('POST /eval-run-all with no body -> 422, no service call', async () => {
    const res = await call({ method: 'POST', url: '/eval-run-all' });
    // A bodyless POST must FAIL here (confirm is required), not default to "confirm".
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
  });

  it('POST /eval-run-all with {confirm:false} or {} -> 422', async () => {
    for (const payload of [{ confirm: false }, {}]) {
      const res = await call({ method: 'POST', url: '/eval-run-all', payload });
      // Only the literal `true` is accepted.
      expect(res.statusCode).toBe(422);
    }
  });

  for (const kind of ['agents', 'skills']) {
    it(`GET /${kind}/:id/eval-estimate?trials=6 -> 422`, async () => {
      const res = await call({ method: 'GET', url: `/${kind}/${OK}/eval-estimate?trials=6` });
      // trials is capped at 5.
      expect(res.statusCode).toBe(422);
    });

    it(`GET /${kind}/:id/eval-estimate with a bad id, trials 0, bad case id -> 422`, async () => {
      for (const url of [
        `/${kind}/${BAD}/eval-estimate`,
        `/${kind}/${OK}/eval-estimate?trials=0`,
        `/${kind}/${OK}/eval-estimate?case_ids=${OK},${BAD}`,
        `/${kind}/${OK}/eval-estimate?host_agent_id=${BAD}`,
      ]) {
        const res = await call({ method: 'GET', url });
        // Each is a validation error at the edge, so the route exists.
        expect(res.statusCode).toBe(422);
      }
    });
  }

  it('GET /eval-batches/:id with a bad uuid -> 422; /eval-batches/current is its own route', async () => {
    const bad = await call({ method: 'GET', url: `/eval-batches/${BAD}` });
    // The parametric route validates the uuid.
    expect(bad.statusCode).toBe(422);
    const app = await buildApp({ config });
    try {
      const routes = app.printRoutes();
      // `current` is registered as a static segment, so `:id` cannot shadow it.
      expect(routes).toContain('current');
    } finally {
      await app.close();
    }
  });
});
