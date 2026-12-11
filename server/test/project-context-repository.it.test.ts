import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { ProjectContextRepository } from '../src/modules/project-context/repository.js';
import { isUniqueViolation } from '../src/platform/db-errors.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[project-context-repository] Docker not available - skipping integration tests.');
}

d('ProjectContextRepository (project_doc_attachments)', () => {
  let pg: PgFixture;
  let repo: ProjectContextRepository;
  let wsA: string;
  let wsB: string;
  let agentA: string;
  let agentB: string;
  let skillA: string;
  let skillA2: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    repo = new ProjectContextRepository(db);
    [{ id: wsA }] = (await db.insert(t.workspaces).values({ name: 'pc-a' }).returning()) as { id: string }[];
    [{ id: wsB }] = (await db.insert(t.workspaces).values({ name: 'pc-b' }).returning()) as { id: string }[];
    const mkAgent = async (ws: string, name: string) =>
      (
        await db
          .insert(t.agents)
          .values({ workspaceId: ws, name, provider: 'openai', model: 'm', systemPrompt: 'p' })
          .returning()
      )[0]!.id;
    const mkSkill = async (ws: string, name: string, enabled = true) =>
      (
        await db
          .insert(t.skills)
          .values({ workspaceId: ws, name, description: 'd', type: 'custom', source: 'manual', body: 'b', enabled })
          .returning()
      )[0]!.id;
    agentA = await mkAgent(wsA, 'agent-a');
    agentB = await mkAgent(wsB, 'agent-b');
    skillA = await mkSkill(wsA, 'skill-a');
    skillA2 = await mkSkill(wsA, 'skill-a2', false);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('table holds only owner + path (no text / repo columns)', async () => {
    const res = await pg.handle.db.execute(
      sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'project_doc_attachments' ORDER BY column_name`,
    );
    expect(res.map((r) => r.column_name)).toEqual([
      'agent_id',
      'created_at',
      'id',
      'owner_kind',
      'path',
      'skill_id',
      'workspace_id',
    ]);
  });

  it('applyOwnerChange adds, lists ordered by path, is idempotent and removes', async () => {
    const r1 = await repo.applyOwnerChange(wsA, 'agent', agentA, {
      add: ['specs/b.md', 'docs/a.md'],
      remove: [],
    });
    expect(r1).toEqual({ inserted: 2, deleted: 0 });
    const again = await repo.applyOwnerChange(wsA, 'agent', agentA, { add: ['docs/a.md'], remove: [] });
    expect(again.inserted).toBe(0);
    expect((await repo.listByOwner(wsA, 'agent', agentA)).map((r) => r.path)).toEqual([
      'docs/a.md',
      'specs/b.md',
    ]);
    const r2 = await repo.applyOwnerChange(wsA, 'agent', agentA, { add: [], remove: ['specs/b.md'] });
    expect(r2.deleted).toBe(1);
    expect((await repo.listByOwner(wsA, 'agent', agentA)).map((r) => r.path)).toEqual(['docs/a.md']);
  });

  it('setOne attaches and detaches a skill path', async () => {
    expect(await repo.setOne(wsA, 'skill', skillA, 'docs/s.md', true)).toBe(true);
    expect((await repo.listByOwner(wsA, 'skill', skillA)).map((r) => r.ownerKind)).toEqual(['skill']);
    expect(await repo.setOne(wsA, 'skill', skillA, 'docs/s.md', false)).toBe(true);
    expect(await repo.listByOwner(wsA, 'skill', skillA)).toEqual([]);
  });

  it('does not change agents.version / skills.version (AC-18)', async () => {
    await repo.applyOwnerChange(wsA, 'agent', agentA, { add: ['docs/v.md'], remove: [] });
    await repo.applyOwnerChange(wsA, 'skill', skillA, { add: ['docs/v.md'], remove: [] });
    await repo.applyOwnerChange(wsA, 'agent', agentA, { add: [], remove: ['docs/v.md'] });
    const [a] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.id, agentA));
    const [s] = await pg.handle.db.select().from(t.skills).where(eq(t.skills.id, skillA));
    expect(a!.version).toBe(1);
    expect(s!.version).toBe(1);
    await repo.applyOwnerChange(wsA, 'skill', skillA, { add: [], remove: ['docs/v.md'] });
  });

  it('rejects a duplicate (agent, path) and a row with two owners', async () => {
    const db = pg.handle.db;
    await db.insert(t.projectDocAttachments).values({
      workspaceId: wsA,
      ownerKind: 'agent',
      agentId: agentA,
      path: 'docs/dup.md',
    });
    let err: unknown;
    try {
      await db.insert(t.projectDocAttachments).values({
        workspaceId: wsA,
        ownerKind: 'agent',
        agentId: agentA,
        path: 'docs/dup.md',
      });
    } catch (e) {
      err = e;
    }
    expect(isUniqueViolation(err)).toBe(true);

    let ckErr: unknown;
    try {
      await db.insert(t.projectDocAttachments).values({
        workspaceId: wsA,
        ownerKind: 'agent',
        agentId: agentA,
        skillId: skillA,
        path: 'docs/both.md',
      });
    } catch (e) {
      ckErr = e;
    }
    expect(ckErr).toBeTruthy();
    await repo.applyOwnerChange(wsA, 'agent', agentA, { add: [], remove: ['docs/dup.md'] });
  });

  it('cross-workspace: foreign owner inserts 0 rows; listAll never leaks ws B', async () => {
    const r = await repo.applyOwnerChange(wsA, 'agent', agentB, { add: ['docs/x.md'], remove: [] });
    expect(r.inserted).toBe(0);
    expect(await repo.setOne(wsA, 'agent', agentB, 'docs/x.md', true)).toBe(false);
    expect(await repo.ownerExists(wsA, 'agent', agentB)).toBe(false);
    expect(await repo.ownerExists(wsB, 'agent', agentB)).toBe(true);

    await repo.applyOwnerChange(wsB, 'agent', agentB, { add: ['docs/b-only.md'], remove: [] });
    const all = await repo.listAll(wsA);
    expect(all.every((row) => row.workspaceId === wsA)).toBe(true);
    expect(all.map((row) => row.path)).not.toContain('docs/b-only.md');
    expect(await repo.listByOwner(wsA, 'agent', agentB)).toEqual([]);
    // remove scoped by ws: ws A cannot delete ws B rows
    const del = await repo.applyOwnerChange(wsA, 'agent', agentB, { add: [], remove: ['docs/b-only.md'] });
    expect(del.deleted).toBe(0);
    expect(await repo.ownersForPath(wsA, 'docs/b-only.md')).toEqual([]);
    expect((await repo.ownersForPath(wsB, 'docs/b-only.md')).map((o) => o.name)).toEqual(['agent-b']);
  });

  it('ownersForPath returns agents and skills with id + name', async () => {
    await repo.applyOwnerChange(wsA, 'agent', agentA, { add: ['docs/shared.md'], remove: [] });
    await repo.applyOwnerChange(wsA, 'skill', skillA, { add: ['docs/shared.md'], remove: [] });
    const owners = await repo.ownersForPath(wsA, 'docs/shared.md');
    expect(owners).toEqual([
      { kind: 'agent', id: agentA, name: 'agent-a' },
      { kind: 'skill', id: skillA, name: 'skill-a' },
    ]);
  });

  it('enabledSkillLinks returns only enabled skills of the workspace', async () => {
    const db = pg.handle.db;
    await db.insert(t.agentSkills).values([
      { agentId: agentA, skillId: skillA, order: 1 },
      { agentId: agentA, skillId: skillA2, order: 0 },
    ]);
    const links = await repo.enabledSkillLinks(wsA);
    expect(links).toEqual([{ agentId: agentA, skillId: skillA, order: 1 }]);
    expect(await repo.enabledSkillLinks(wsB)).toEqual([]);
  });

  it('getRepo is scoped by workspace', async () => {
    const [r] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: wsA, owner: 'o', name: 'n', fullName: 'o/n', clonePath: '/c' })
      .returning();
    expect(await repo.getRepo(wsA, r!.id)).toEqual({ id: r!.id, owner: 'o', name: 'n', clonePath: '/c' });
    expect(await repo.getRepo(wsB, r!.id)).toBeUndefined();
  });

  it('deleting the agent / skill deletes its rows (EC-14)', async () => {
    const db = pg.handle.db;
    await db.delete(t.agents).where(eq(t.agents.id, agentA));
    await db.delete(t.skills).where(eq(t.skills.id, skillA));
    const left = await db.select().from(t.projectDocAttachments).where(eq(t.projectDocAttachments.workspaceId, wsA));
    expect(left).toEqual([]);
  });
});
