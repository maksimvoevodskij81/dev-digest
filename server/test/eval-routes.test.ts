import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/** No-DB route smoke: params/body/query are validated before any service or DB access. */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const BAD = 'not-a-uuid';
const OK = '00000000-0000-4000-8000-000000000001';

const idRoutes: Array<[string, string]> = [
  ['GET', `/agents/${BAD}/eval-cases`],
  ['POST', `/agents/${BAD}/eval-cases`],
  ['GET', `/skills/${BAD}/eval-cases`],
  ['POST', `/skills/${BAD}/eval-cases`],
  ['GET', `/eval-cases/${BAD}`],
  ['PUT', `/eval-cases/${BAD}`],
  ['DELETE', `/eval-cases/${BAD}`],
  ['POST', `/eval-cases/${BAD}/confirm`],
  ['GET', `/findings/${BAD}/eval-draft`],
  ['POST', `/agents/${BAD}/eval-runs`],
  ['POST', `/skills/${BAD}/eval-runs`],
  ['GET', `/eval-runs/${BAD}`],
  ['POST', `/eval-runs/${BAD}/promote`],
  ['GET', `/agents/${BAD}/eval-overview`],
  ['GET', `/skills/${BAD}/eval-overview`],
];

describe('eval routes (no DB)', () => {
  for (const [method, url] of idRoutes) {
    it(`${method} ${url} -> 422 validation_error`, async () => {
      const app = await buildApp({ config });
      try {
        const res = await app.inject({ method: method as 'GET', url, payload: method === 'GET' ? undefined : {} });
        // A missing route would be 404; a bad uuid must be rejected at the edge.
        expect(res.statusCode).toBe(422);
        expect(res.json().error.code).toBe('validation_error');
      } finally {
        await app.close();
      }
    });
  }

  it('POST eval-runs with trials: 9 -> 422', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'POST', url: `/agents/${OK}/eval-runs`, payload: { trials: 9 } });
      // trials is capped at 5 by the contract.
      expect(res.statusCode).toBe(422);
    } finally {
      await app.close();
    }
  });

  it('GET /eval-runs/compare with a bad uuid -> 422 (not shadowed by /eval-runs/:id)', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'GET', url: `/eval-runs/compare?base=${BAD}&head=${OK}` });
      // If :id had won, the error would be about params, not querystring; both 422, so check the message.
      expect(res.statusCode).toBe(422);
      expect(JSON.stringify(res.json())).toMatch(/base/);
    } finally {
      await app.close();
    }
  });

  it('GET /eval-runs/compare without query -> 422, /eval-runs/active is its own route', async () => {
    const app = await buildApp({ config });
    try {
      const bare = await app.inject({ method: 'GET', url: '/eval-runs/compare' });
      // Missing base/head is a query error, so the route exists and is not shadowed.
      expect(bare.statusCode).toBe(422);
      const routes = app.printRoutes();
      // The static `active` route is registered next to the parametric one.
      expect(routes).toContain('active');
    } finally {
      await app.close();
    }
  });

  it('GET overview with days=5 -> 422', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'GET', url: `/agents/${OK}/eval-overview?days=5` });
      // Only 7, 30, 90 and all are allowed.
      expect(res.statusCode).toBe(422);
    } finally {
      await app.close();
    }
  });
});
