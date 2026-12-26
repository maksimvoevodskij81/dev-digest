import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[skills] Docker not available — skipping integration tests.');
}

type Named = { id: string; name: string; enabled: boolean; agent_count: number };

/**
 * Skills CRUD + versioning + agent links against a real Postgres (spec §8).
 */
d('skills (Postgres)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const create = (name: string, body = '# Rules\n- one') =>
    app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name, type: 'convention', body, description: 'Use when testing' },
    });

  const agentNamed = async (name: string) => {
    const [agent] = await pg.handle.db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, name)));
    return agent!;
  };

  it('seed is idempotent: 6 skills, 3 linked to the Security Reviewer in order', async () => {
    await seed(pg.handle.db); // a second run must not duplicate anything
    const list = (await app.inject({ method: 'GET', url: '/skills' })).json() as Named[];
    const names = list.map((s) => s.name);
    for (const n of [
      'pr-quality-rubric',
      'no-then-chains',
      'secret-leakage-gate',
      'lethal-trifecta',
      'phantom-api-gate',
      'test-coverage-nudge',
    ]) {
      expect(names.filter((x) => x === n)).toHaveLength(1);
    }
    expect(names).toEqual([...names].sort());
    expect(list.find((s) => s.name === 'phantom-api-gate')!.enabled).toBe(false);
    expect(list.find((s) => s.name === 'secret-leakage-gate')!.agent_count).toBe(1);
    expect(list.find((s) => s.name === 'no-then-chains')!.agent_count).toBe(0);

    const security = await agentNamed('Security Reviewer');
    const links = (
      await app.inject({ method: 'GET', url: `/agents/${security.id}/skills` })
    ).json() as Array<{ skill_id: string }>;
    const byId = new Map(list.map((s) => [s.id, s.name]));
    expect(links.map((l) => byId.get(l.skill_id))).toEqual([
      'pr-quality-rubric',
      'secret-leakage-gate',
      'lethal-trifecta',
    ]);

    const counts = (await app.inject({ method: 'GET', url: '/agents/skill-counts' })).json();
    expect(counts[security.id]).toBe(3);
    expect(counts[(await agentNamed('General Reviewer')).id]).toBe(0);
  });

  it('re-seed does not bring back a demo link the user removed', async () => {
    const security = await agentNamed('Security Reviewer');
    const before = (
      await app.inject({ method: 'GET', url: `/agents/${security.id}/skills` })
    ).json() as Array<{ skill_id: string }>;
    const kept = before.slice(1).map((l) => l.skill_id); // user unlinks the first one
    await app.inject({
      method: 'POST',
      url: `/agents/${security.id}/skills`,
      payload: { skill_ids: kept },
    });
    await seed(pg.handle.db);
    const after = (
      await app.inject({ method: 'GET', url: `/agents/${security.id}/skills` })
    ).json() as Array<{ skill_id: string }>;
    expect(after.map((l) => l.skill_id)).toEqual(kept);
    // restore for the following tests
    await app.inject({
      method: 'POST',
      url: `/agents/${security.id}/skills`,
      payload: { skill_ids: before.map((l) => l.skill_id) },
    });
  });

  it('import accepts archives above the app-wide 1 MB body limit (up to the 5 MB contract)', async () => {
    // Small SKILL.md + a ~2 MB incompressible asset: the request is far over 1 MB.
    const asset = new Uint8Array(2 * 1024 * 1024).map(() => Math.floor(Math.random() * 256));
    const zip = zipSync(
      {
        'SKILL.md': strToU8('---\nname: big-skill\ntype: custom\n---\n# Big\n- rule'),
        'assets/blob.bin': asset,
      },
      { level: 0 },
    );
    const res = await app.inject({
      method: 'POST',
      url: '/skills/import',
      payload: { filename: 'big.zip', content_base64: Buffer.from(zip).toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().name).toBe('big-skill');
    expect(res.json().ignored_files).toContain('assets/blob.bin');
  });

  it('POST creates a row in Postgres (v1 + skill_versions v1); deleting the row hides it from GET', async () => {
    const res = await create('crud-skill');
    expect(res.statusCode).toBe(201);
    const skill = res.json();
    expect(skill).toMatchObject({ name: 'crud-skill', version: 1, source: 'manual', enabled: true });

    const [row] = await pg.handle.db.select().from(t.skills).where(eq(t.skills.id, skill.id));
    expect(row?.workspaceId).toBe(workspaceId);
    const versions = await pg.handle.db
      .select()
      .from(t.skillVersions)
      .where(eq(t.skillVersions.skillId, skill.id));
    expect(versions.map((v) => v.version)).toEqual([1]);

    // Delete straight in the DB → the API no longer returns it.
    await pg.handle.db.delete(t.skills).where(eq(t.skills.id, skill.id));
    const list = (await app.inject({ method: 'GET', url: '/skills' })).json() as Named[];
    expect(list.some((s) => s.id === skill.id)).toBe(false);
    expect((await app.inject({ method: 'GET', url: `/skills/${skill.id}` })).statusCode).toBe(404);
  });

  it('duplicate name in the workspace → 422; invalid name → 422', async () => {
    expect((await create('dup-skill')).statusCode).toBe(201);
    const again = await create('dup-skill');
    expect(again.statusCode).toBe(422);
    expect(again.json().error.code).toBe('validation_error');
    expect((await create('Not Kebab')).statusCode).toBe(422);
  });

  it('PUT with only expected_version or an unchanged body returns the skill (no empty UPDATE, no 500)', async () => {
    const created = (await create('noop-update-skill', 'same body')).json();
    const a = await app.inject({ method: 'PUT', url: `/skills/${created.id}`, payload: { expected_version: 1 } });
    // expected: nothing to write, the existing skill comes back unchanged
    expect(a.statusCode).toBe(200);
    expect(a.json()).toMatchObject({ id: created.id, version: 1, body: 'same body' });
    const b = await app.inject({ method: 'PUT', url: `/skills/${created.id}`, payload: { body: 'same body' } });
    expect(b.statusCode).toBe(200);
    expect(b.json()).toMatchObject({ version: 1 });
  });

  it('PUT body → v2 row; metadata-only keeps v2; versions newest first; restore v1 → v3', async () => {
    const id = (await create('versioned-skill', 'body one')).json().id as string;

    const v2 = await app.inject({ method: 'PUT', url: `/skills/${id}`, payload: { body: 'body two' } });
    expect(v2.statusCode).toBe(200);
    expect(v2.json()).toMatchObject({ version: 2, body: 'body two' });

    const meta = await app.inject({
      method: 'PUT',
      url: `/skills/${id}`,
      payload: { enabled: false, description: 'x' },
    });
    expect(meta.json()).toMatchObject({ version: 2, enabled: false, description: 'x' });

    const rows = await pg.handle.db
      .select()
      .from(t.skillVersions)
      .where(eq(t.skillVersions.skillId, id));
    expect(rows.map((r) => r.version).sort()).toEqual([1, 2]);

    const versions = (await app.inject({ method: 'GET', url: `/skills/${id}/versions` })).json();
    expect(versions.map((v: { version: number; current: boolean }) => [v.version, v.current])).toEqual([
      [2, true],
      [1, false],
    ]);

    const restored = await app.inject({
      method: 'POST',
      url: `/skills/${id}/restore`,
      payload: { version: 1 },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ version: 3, body: 'body one' });
    const after = (await app.inject({ method: 'GET', url: `/skills/${id}/versions` })).json();
    expect(after.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);
    expect(after[0].body).toBe('body one');

    const missing = await app.inject({
      method: 'POST',
      url: `/skills/${id}/restore`,
      payload: { version: 99 },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('DELETE /skills/:id → 204, cascades links and versions', async () => {
    const id = (await create('doomed-skill')).json().id as string;
    const agent = await agentNamed('General Reviewer');
    const linked = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_id: id },
    });
    expect(linked.statusCode).toBe(200);

    const del = await app.inject({ method: 'DELETE', url: `/skills/${id}` });
    expect(del.statusCode).toBe(204);
    expect(
      await pg.handle.db.select().from(t.skillVersions).where(eq(t.skillVersions.skillId, id)),
    ).toHaveLength(0);
    expect(
      await pg.handle.db.select().from(t.agentSkills).where(eq(t.agentSkills.skillId, id)),
    ).toHaveLength(0);
    expect((await app.inject({ method: 'DELETE', url: `/skills/${id}` })).statusCode).toBe(404);
  });

  it('import returns a preview and writes nothing', async () => {
    const before = await pg.handle.db.select().from(t.skills);
    const res = await app.inject({
      method: 'POST',
      url: '/skills/import',
      payload: {
        filename: 'flaky-tests.md',
        content_base64: Buffer.from('---\ntype: rubric\n---\nNo sleeps in tests.').toString('base64'),
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'flaky-tests',
      type: 'rubric',
      body: 'No sleeps in tests.',
      ignored_files: [],
    });
    expect(await pg.handle.db.select().from(t.skills)).toHaveLength(before.length);

    const bad = await app.inject({
      method: 'POST',
      url: '/skills/import',
      payload: { filename: 'x.exe', content_base64: 'AAAA' },
    });
    expect(bad.statusCode).toBe(422);
  });

  it('cross-workspace: foreign skill is 404 for GET/PUT and for linking (set + link one)', async () => {
    const db = pg.handle.db;
    const [otherWs] = await db.insert(t.workspaces).values({ name: 'other-skills' }).returning();
    const [foreign] = await db
      .insert(t.skills)
      .values({
        workspaceId: otherWs!.id,
        name: 'foreign',
        description: '',
        type: 'custom',
        source: 'manual',
        body: 'x',
      })
      .returning();
    const agent = await agentNamed('Security Reviewer');
    const linksBefore = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/skills` })).json();

    expect((await app.inject({ method: 'GET', url: `/skills/${foreign!.id}` })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: 'PUT', url: `/skills/${foreign!.id}`, payload: { body: 'y' } }))
        .statusCode,
    ).toBe(404);

    const own = (await create('own-skill')).json().id as string;
    const set = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [own, foreign!.id] },
    });
    expect(set.statusCode).toBe(404);
    const one = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_id: foreign!.id },
    });
    expect(one.statusCode).toBe(404);

    // The rejected set left the existing links untouched.
    const linksAfter = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/skills` })).json();
    expect(linksAfter).toEqual(linksBefore);
  });

  it('POST /agents/:id/skills sets the order; duplicates → 422; unknown agent → 404', async () => {
    const a = (await create('order-a')).json().id as string;
    const b = (await create('order-b')).json().id as string;
    const agent = await agentNamed('Performance Reviewer');
    const res = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [b, a] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      { agent_id: agent.id, skill_id: b, order: 0 },
      { agent_id: agent.id, skill_id: a, order: 1 },
    ]);
    const dup = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [a, a] },
    });
    expect(dup.statusCode).toBe(422);
    const ghost = '00000000-0000-0000-0000-000000000000';
    expect((await app.inject({ method: 'GET', url: `/agents/${ghost}/skills` })).statusCode).toBe(404);
  });
});
