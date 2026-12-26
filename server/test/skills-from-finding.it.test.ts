import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

/** Add-to-skill draft + change note on save (AC-71), real Postgres. */
d('skills from finding (Postgres)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let findingId: string;
  const missing = '99999999-9999-4999-8999-999999999999';

  const versionCount = async (skillId: string) =>
    (await pg.handle.db.select().from(t.skillVersions).where(eq(t.skillVersions.skillId, skillId))).length;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    const { workspaceId: ws } = await seed(db);
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({
      config,
      db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
    const [repo] = await db.insert(t.repos).values({ workspaceId: ws, owner: 'a', name: 'r', fullName: 'a/r' }).returning();
    const [pr] = await db.insert(t.pullRequests).values({
      workspaceId: ws, repoId: repo!.id, number: 1, title: 'p', author: 'a', branch: 'b', base: 'main', headSha: 's',
    }).returning();
    const [review] = await db.insert(t.reviews).values({ workspaceId: ws, prId: pr!.id, kind: 'review', source: 'copilot' }).returning();
    const [f] = await db.insert(t.findings).values({
      reviewId: review!.id, file: 'src/a.ts', startLine: 7, endLine: 7, severity: 'WARNING', category: 'bug',
      title: 'Null deref', rationale: 'can be null', confidence: 0.9, source: 'copilot',
      htmlUrl: 'https://github.com/a/r/pull/1#discussion_r5',
    }).returning();
    findingId = f!.id;
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const createSkill = async (name: string) =>
    (await app.inject({ method: 'POST', url: '/skills', payload: { name, type: 'convention', body: '# R\n- one' } })).json() as { id: string };

  it('GET skill-draft returns text and writes nothing, even with no skill (EC-39)', async () => {
    const before = (await pg.handle.db.select().from(t.skills)).length;
    const res = await app.inject({ method: 'GET', url: `/findings/${findingId}/skill-draft` });
    // expected: draft built from the finding, no rows created
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.finding_id).toBe(findingId);
    expect(body.source).toBe('copilot');
    expect(body.text).toContain('Null deref');
    expect(body.text).toContain('src/a.ts:7');
    expect(body.change_note).toContain(findingId);
    expect((await pg.handle.db.select().from(t.skills)).length).toBe(before);
  });

  it('GET skill-draft of an unknown finding is 404', async () => {
    const res = await app.inject({ method: 'GET', url: `/findings/${missing}/skill-draft` });
    expect(res.statusCode).toBe(404);
  });

  it('PUT with from_finding creates version N+1 with a change note; the draft write is the only write', async () => {
    const skill = await createSkill('from-finding-ok');
    const res = await app.inject({
      method: 'PUT',
      url: `/skills/${skill.id}`,
      payload: { body: '# R\n- one\n- two', from_finding: { finding_id: findingId } },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().version).toBe(2);
    const versions = (await app.inject({ method: 'GET', url: `/skills/${skill.id}/versions` })).json() as Array<{
      version: number; change_note: string | null;
    }>;
    // expected: newest version carries the finding id and source; v1 has no note
    expect(versions[0]!.version).toBe(2);
    expect(versions[0]!.change_note).toContain(findingId);
    expect(versions[0]!.change_note).toContain('copilot');
    expect(versions[1]!.change_note ?? null).toBeNull();
    const [row] = await pg.handle.db.select().from(t.skillVersions).where(eq(t.skillVersions.skillId, skill.id));
    expect(row).toBeDefined();
  });

  it('PUT without from_finding is unchanged (no note)', async () => {
    const skill = await createSkill('from-finding-none');
    await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: '# R\n- changed' } });
    const versions = (await app.inject({ method: 'GET', url: `/skills/${skill.id}/versions` })).json() as Array<{ change_note: string | null }>;
    expect(versions[0]!.change_note ?? null).toBeNull();
  });

  it('PUT with an unknown finding id fails and adds no version', async () => {
    const skill = await createSkill('from-finding-bad');
    const res = await app.inject({
      method: 'PUT',
      url: `/skills/${skill.id}`,
      payload: { body: '# R\n- two', from_finding: { finding_id: missing } },
    });
    expect([404, 422]).toContain(res.statusCode);
    expect(await versionCount(skill.id)).toBe(1);
  });

  it('metadata-only PUT ignores from_finding', async () => {
    const skill = await createSkill('from-finding-meta');
    const res = await app.inject({
      method: 'PUT',
      url: `/skills/${skill.id}`,
      payload: { description: 'new', from_finding: { finding_id: findingId } },
    });
    expect(res.statusCode).toBe(200);
    expect(await versionCount(skill.id)).toBe(1);
  });

  it('PUT with a stale expected_version is 409 skill_version_conflict and writes nothing', async () => {
    const skill = await createSkill('from-finding-conflict');
    await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: '# R\n- two' } }); // now v2
    const res = await app.inject({
      method: 'PUT',
      url: `/skills/${skill.id}`,
      payload: { body: '# R\n- three', expected_version: 1, from_finding: { finding_id: findingId } },
    });
    // expected: conflict with the current version; no v3
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({
      code: 'skill_version_conflict',
      details: { current_version: 2, expected_version: 1 },
    });
    expect(await versionCount(skill.id)).toBe(2);
    const ok = await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: '# R\n- three', expected_version: 2 } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().version).toBe(3);
  });
});
