import { and, asc, eq, inArray } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { Db, DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * Project Context data-access. Owns `project_doc_attachments`: rows are only
 * (owner, repo-relative path), never text or a repo id (AC-17). Every query is
 * scoped by `workspaceId`. No business rules here (limits, listing, validation
 * live in the service/helpers).
 */

export type AttachmentRow = typeof t.projectDocAttachments.$inferSelect;
export type OwnerKind = AttachmentRow['ownerKind'];

export interface OwnerRef {
  kind: OwnerKind;
  id: string;
  name: string;
}

export interface RepoRef {
  id: string;
  owner: string;
  name: string;
  clonePath: string | null;
}

export interface OwnerChange {
  add: string[];
  remove: string[];
}

export class ProjectContextRepository {
  constructor(private db: Db) {}

  /** Attachments of one owner, ordered by path. Empty when the owner is not in `ws`. */
  async listByOwner(ws: string, kind: OwnerKind, ownerId: string): Promise<AttachmentRow[]> {
    const col = kind === 'agent' ? t.projectDocAttachments.agentId : t.projectDocAttachments.skillId;
    return this.db
      .select()
      .from(t.projectDocAttachments)
      .where(
        and(
          eq(t.projectDocAttachments.workspaceId, ws),
          eq(t.projectDocAttachments.ownerKind, kind),
          eq(col, ownerId),
        ),
      )
      .orderBy(asc(t.projectDocAttachments.path));
  }

  /**
   * Add and remove paths of one owner. Insert is an insert-select that copies
   * `workspace_id` from the owner row filtered by `ws`, so an owner of another
   * workspace inserts 0 rows. Existing (owner, path) pairs are skipped. Pass the
   * service's transaction as `exec` to run both statements atomically.
   * Never touches `agents.version` / `skills.version` (AC-18).
   * Returns the number of rows inserted and deleted.
   */
  async applyOwnerChange(
    ws: string,
    kind: OwnerKind,
    ownerId: string,
    change: OwnerChange,
    exec: DbExecutor = this.db,
  ): Promise<{ inserted: number; deleted: number }> {
    let deleted = 0;
    if (change.remove.length > 0) {
      deleted = await this.deleteRows(exec, ws, kind, ownerId, change.remove);
    }
    let inserted = 0;
    if (change.add.length > 0) {
      inserted = await this.insertRows(exec, ws, kind, ownerId, change.add);
    }
    return { inserted, deleted };
  }

  /** Attach (`true`) or detach (`false`) one path. Returns true when a row changed. */
  async setOne(
    ws: string,
    kind: OwnerKind,
    ownerId: string,
    path: string,
    attached: boolean,
    exec: DbExecutor = this.db,
  ): Promise<boolean> {
    const n = attached
      ? await this.insertRows(exec, ws, kind, ownerId, [path])
      : await this.deleteRows(exec, ws, kind, ownerId, [path]);
    return n > 0;
  }

  /** Every attachment in the workspace, ordered by path then id. */
  async listAll(ws: string): Promise<AttachmentRow[]> {
    return this.db
      .select()
      .from(t.projectDocAttachments)
      .where(eq(t.projectDocAttachments.workspaceId, ws))
      .orderBy(asc(t.projectDocAttachments.path), asc(t.projectDocAttachments.id));
  }

  /** Agents and skills (id + name) that have `path` attached. */
  async ownersForPath(ws: string, path: string): Promise<OwnerRef[]> {
    const a = await this.db
      .select({ id: t.agents.id, name: t.agents.name })
      .from(t.projectDocAttachments)
      .innerJoin(t.agents, eq(t.agents.id, t.projectDocAttachments.agentId))
      .where(
        and(
          eq(t.projectDocAttachments.workspaceId, ws),
          eq(t.agents.workspaceId, ws),
          eq(t.projectDocAttachments.path, path),
        ),
      )
      .orderBy(asc(t.agents.name));
    const s = await this.db
      .select({ id: t.skills.id, name: t.skills.name })
      .from(t.projectDocAttachments)
      .innerJoin(t.skills, eq(t.skills.id, t.projectDocAttachments.skillId))
      .where(
        and(
          eq(t.projectDocAttachments.workspaceId, ws),
          eq(t.skills.workspaceId, ws),
          eq(t.projectDocAttachments.path, path),
        ),
      )
      .orderBy(asc(t.skills.name));
    return [
      ...a.map((r) => ({ kind: 'agent' as const, ...r })),
      ...s.map((r) => ({ kind: 'skill' as const, ...r })),
    ];
  }

  /** Links agent -> enabled skill, in `agent_skills.order` order. */
  async enabledSkillLinks(ws: string): Promise<{ agentId: string; skillId: string; order: number }[]> {
    return this.db
      .select({
        agentId: t.agentSkills.agentId,
        skillId: t.agentSkills.skillId,
        order: t.agentSkills.order,
      })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
      .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
      .where(and(eq(t.skills.enabled, true), eq(t.skills.workspaceId, ws), eq(t.agents.workspaceId, ws)))
      .orderBy(asc(t.agentSkills.agentId), asc(t.agentSkills.order));
  }

  async ownerExists(ws: string, kind: OwnerKind, id: string): Promise<boolean> {
    const table = kind === 'agent' ? t.agents : t.skills;
    const rows = await this.db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, id), eq(table.workspaceId, ws)))
      .limit(1);
    return rows.length > 0;
  }

  async getRepo(ws: string, repoId: string): Promise<RepoRef | undefined> {
    const [row] = await this.db
      .select({
        id: t.repos.id,
        owner: t.repos.owner,
        name: t.repos.name,
        clonePath: t.repos.clonePath,
      })
      .from(t.repos)
      .where(and(eq(t.repos.id, repoId), eq(t.repos.workspaceId, ws)))
      .limit(1);
    return row;
  }

  private async insertRows(
    exec: DbExecutor,
    ws: string,
    kind: OwnerKind,
    ownerId: string,
    paths: string[],
  ): Promise<number> {
    const list = sql.join(
      paths.map((p) => sql`(${p})`),
      sql`, `,
    );
    const owner =
      kind === 'agent'
        ? sql`SELECT o.workspace_id, 'agent', o.id, NULL::uuid, v.path FROM agents o CROSS JOIN (VALUES ${list}) AS v(path) WHERE o.id = ${ownerId} AND o.workspace_id = ${ws}`
        : sql`SELECT o.workspace_id, 'skill', NULL::uuid, o.id, v.path FROM skills o CROSS JOIN (VALUES ${list}) AS v(path) WHERE o.id = ${ownerId} AND o.workspace_id = ${ws}`;
    const res = await exec.execute(
      sql`INSERT INTO project_doc_attachments (workspace_id, owner_kind, agent_id, skill_id, path) ${owner} ON CONFLICT DO NOTHING RETURNING id`,
    );
    return res.length;
  }

  private async deleteRows(
    exec: DbExecutor,
    ws: string,
    kind: OwnerKind,
    ownerId: string,
    paths: string[],
  ): Promise<number> {
    const col = kind === 'agent' ? t.projectDocAttachments.agentId : t.projectDocAttachments.skillId;
    const rows = await exec
      .delete(t.projectDocAttachments)
      .where(
        and(
          eq(t.projectDocAttachments.workspaceId, ws),
          eq(t.projectDocAttachments.ownerKind, kind),
          eq(col, ownerId),
          inArray(t.projectDocAttachments.path, paths),
        ),
      )
      .returning({ id: t.projectDocAttachments.id });
    return rows.length;
  }
}
