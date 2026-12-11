import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/** No-DB route smoke: params/bodies are validated before any service/DB access. */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const UUID = '11111111-1111-4111-8111-111111111111';

describe('project-context routes (no DB)', () => {
  it('GET /repos/not-a-uuid/project-context/docs -> 422 validation_error', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({ method: 'GET', url: '/repos/not-a-uuid/project-context/docs' });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    } finally {
      await app.close();
    }
  });

  it('PUT /agents/:id/project-context with paths: [1] -> 422', async () => {
    const app = await buildApp({ config });
    try {
      const res = await app.inject({
        method: 'PUT',
        url: `/agents/${UUID}/project-context`,
        payload: { repo_id: UUID, paths: [1] },
      });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    } finally {
      await app.close();
    }
  });

  it('registers exactly the 8 frozen routes, with no write route for documents', async () => {
    const app = await buildApp({ config });
    try {
      await app.ready();
      const found = new Set<string>();
      for (const method of ['GET', 'PUT', 'POST', 'PATCH', 'DELETE'] as const) {
        for (const url of [
          '/repos/:id/project-context/docs',
          '/repos/:id/project-context/doc',
          '/repos/:id/project-context/attached-to',
          '/repos/:id/project-context/attachments',
          '/agents/:id/project-context',
          '/skills/:id/project-context',
        ]) {
          if (app.hasRoute({ method, url })) found.add(`${method} ${url}`);
        }
      }
      expect([...found].sort()).toEqual(
        [
          'GET /repos/:id/project-context/docs',
          'GET /repos/:id/project-context/doc',
          'GET /repos/:id/project-context/attached-to',
          'PUT /repos/:id/project-context/attachments',
          'GET /agents/:id/project-context',
          'PUT /agents/:id/project-context',
          'GET /skills/:id/project-context',
          'PUT /skills/:id/project-context',
        ].sort(),
      );
      // Nothing else is mounted under project-context (no POST/DELETE, no resolved-text route).
      const printed = app.printRoutes({ commonPrefix: false });
      expect(printed).not.toMatch(/resolve/i);
    } finally {
      await app.close();
    }
  });
});
