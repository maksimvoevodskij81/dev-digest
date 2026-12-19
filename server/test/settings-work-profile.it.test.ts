import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockSecretsProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('Settings: work_owners / work_models round trip (Testcontainers pg)', () => {
  let pg: PgFixture;
  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('PUT trims owners and drops blanks; GET returns them with work_models', async () => {
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { secrets: new MockSecretsProvider() },
    });
    const work_models = { review: 'claude-sonnet-5-5', cheap: 'claude-haiku-5-5' };
    const put = await app.inject({
      method: 'PUT',
      url: '/settings',
      payload: { work_owners: [' SkillsTown ', ''], work_models },
    });
    expect(put.statusCode).toBe(200);
    const get = await app.inject({ method: 'GET', url: '/settings' });
    // Owner is trimmed, the blank entry is gone.
    expect(get.json().work_owners).toEqual(['SkillsTown']);
    expect(get.json().work_models).toEqual(work_models);
    await app.close();
  });

  it('51 owners -> 422', async () => {
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { secrets: new MockSecretsProvider() },
    });
    const res = await app.inject({
      method: 'PUT',
      url: '/settings',
      payload: { work_owners: Array.from({ length: 51 }, (_, i) => `o${i}`) },
    });
    expect(res.statusCode).toBe(422);
    await app.close();
  });
});
