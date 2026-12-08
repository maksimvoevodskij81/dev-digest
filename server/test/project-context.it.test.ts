import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import type {
  AttachmentsView,
  DocAttachedTo,
  ProjectDocContent,
  ProjectDocList,
} from '@devdigest/shared/contracts/project-context.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[project-context] Docker not available - skipping integration tests.');
}

const A = 'docs/a.md';
const B = 'specs/b.md';
const C = 'insights/c.md';
/** Attached to the owner but absent from the clone (not in the repo-visible list). */
const GONE = 'docs/gone.md';

/** Project Context routes against a real Postgres and a fixture clone directory. */
d('project-context routes (Postgres)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let repoId: string;
  let agentId: string;
  let clone: string;

  const attachments = async (kind: 'agents' | 'skills', id: string): Promise<AttachmentsView> =>
    (await app.inject({ method: 'GET', url: `/${kind}/${id}/project-context?repoId=${repoId}` })).json();
  const putOwner = (id: string, paths: string[], detach: string[] = []) =>
    app.inject({
      method: 'PUT',
      url: `/agents/${id}/project-context`,
      payload: { repo_id: repoId, paths, detach },
    });
  const toggle = (path: string, attached: boolean) =>
    app.inject({
      method: 'PUT',
      url: `/repos/${repoId}/project-context/attachments`,
      payload: { path, owner_kind: 'agent', owner_id: agentId, attached },
    });
  const attachedPaths = async () =>
    [...(await attachments('agents', agentId)).paths].sort();

  beforeAll(async () => {
    clone = await mkdtemp(join(tmpdir(), 'pc-it-'));
    for (const [p, text] of [
      [A, '# A\nalpha'],
      [B, '# B\nbeta'],
      [C, '# C\ngamma'],
    ] as const) {
      await mkdir(dirname(join(clone, p)), { recursive: true });
      await writeFile(join(clone, p), text);
    }

    pg = await startPg();
    const db = pg.handle.db;
    const { workspaceId } = await seed(db);
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'pc', fullName: 'acme/pc', clonePath: clone })
      .returning();
    repoId = repo!.id;
    const [agent] = await db
      .insert(t.agents)
      .values({ workspaceId, name: 'pc-agent', provider: 'openai', model: 'm', systemPrompt: 'p' })
      .returning();
    agentId = agent!.id;

    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({
      config,
      db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (clone) await rm(clone, { recursive: true, force: true });
  });

  it('lists the documents of the clone', async () => {
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/project-context/docs` });
    expect(res.statusCode).toBe(200);
    const list = res.json() as ProjectDocList;
    expect(list.status).toBe('ok');
    expect(list.docs.map((x) => x.path).sort()).toEqual([A, B, C].sort());
  });

  it('previews a listed doc; a path outside the list or the clone -> 404', async () => {
    const ok = await app.inject({
      method: 'GET',
      url: `/repos/${repoId}/project-context/doc?path=${encodeURIComponent(A)}`,
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as ProjectDocContent).text).toContain('alpha');

    const bad = await app.inject({
      method: 'GET',
      url: `/repos/${repoId}/project-context/doc?path=${encodeURIComponent('../../.env')}`,
    });
    expect(bad.statusCode).toBe(404);
  });

  it('attach from the page shows up in the agent view (AC-13), version unchanged', async () => {
    const before = (await pg.handle.db.select().from(t.agents).where(eq(t.agents.id, agentId)))[0]!;
    const res = await toggle(A, true);
    expect(res.statusCode).toBe(200);
    expect(await attachedPaths()).toEqual([A]);
    const attachedTo = (
      await app.inject({
        method: 'GET',
        url: `/repos/${repoId}/project-context/attached-to?path=${encodeURIComponent(A)}`,
      })
    ).json() as DocAttachedTo;
    expect(JSON.stringify(attachedTo)).toContain(agentId);

    const put = await putOwner(agentId, [A]);
    expect(put.statusCode).toBe(200);
    const after = (await pg.handle.db.select().from(t.agents).where(eq(t.agents.id, agentId)))[0]!;
    expect(after.version).toBe(before.version);
  });

  it('two surfaces on one owner: editor PUT replaces visible paths, keeps unlisted ones', async () => {
    await putOwner(agentId, [], [A, B, C, GONE]);
    await toggle(A, true);
    const [agentRow] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.id, agentId));
    await pg.handle.db
      .insert(t.projectDocAttachments)
      .values({ workspaceId: agentRow!.workspaceId, ownerKind: 'agent', agentId, path: GONE });
    // The editor sees the list {A,B}; it asks for exactly [B]. A is replaced, GONE is kept.
    const res = await putOwner(agentId, [B]);
    expect(res.statusCode).toBe(200);
    expect(await attachedPaths()).toEqual([GONE, B].sort());
    const view = await attachments('agents', agentId);
    expect(view.not_in_repo).toEqual([GONE]);
  });

  it('PUT with an unlisted new path -> 422 validation_error', async () => {
    const res = await putOwner(agentId, ['docs/missing.md']);
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
  });

  it('an agent of another workspace -> 404', async () => {
    const [ws] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [other] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId: ws!.id, name: 'other-agent', provider: 'openai', model: 'm', systemPrompt: 'p' })
      .returning();
    const res = await app.inject({
      method: 'GET',
      url: `/agents/${other!.id}/project-context?repoId=${repoId}`,
    });
    expect(res.statusCode).toBe(404);
  });
});
