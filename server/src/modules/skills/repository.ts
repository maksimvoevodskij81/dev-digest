import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { SkillSource, SkillType } from '@devdigest/shared';
import type { Db, DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { SkillRow, SkillVersionRow } from '../../db/rows.js';

export type { SkillRow, SkillVersionRow };
export type FindingRow = typeof t.findings.$inferSelect;

/**
 * Skills data access: `skills` + `skill_versions` (+ a grouped read over
 * `agent_skills` for the agent count). Every skill query is scoped by
 * `workspaceId`. Write methods take an optional executor so the service can run
 * them inside one transaction.
 */

export interface InsertSkill {
  workspaceId: string;
  name: string;
  description: string;
  type: SkillType;
  source: SkillSource;
  body: string;
  enabled: boolean;
  version: number;
}

export interface UpdateSkill {
  name?: string;
  description?: string;
  type?: SkillType;
  body?: string;
  enabled?: boolean;
  version?: number;
}

export interface SkillWithCount {
  skill: SkillRow;
  agentCount: number;
}

export class SkillsRepository {
  constructor(private db: Db) {}

  /** All skills of a workspace with their agent count — one grouped query. */
  async listWithAgentCount(workspaceId: string): Promise<SkillWithCount[]> {
    const rows = await this.db
      .select({
        skill: t.skills,
        agentCount: sql<number>`count(${t.agentSkills.agentId})::int`,
      })
      .from(t.skills)
      .leftJoin(t.agentSkills, eq(t.agentSkills.skillId, t.skills.id))
      .where(eq(t.skills.workspaceId, workspaceId))
      .groupBy(t.skills.id)
      .orderBy(asc(t.skills.name));
    return rows.map((r) => ({ skill: r.skill, agentCount: Number(r.agentCount) }));
  }

  async getById(
    workspaceId: string,
    id: string,
    exec: DbExecutor = this.db,
  ): Promise<SkillRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)));
    return row;
  }

  /** Same as getById but row-locks the skill until the transaction ends
   *  (serialises concurrent version bumps). */
  async getForUpdate(
    workspaceId: string,
    id: string,
    exec: DbExecutor,
  ): Promise<SkillRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .for('update');
    return row;
  }

  async getByName(
    workspaceId: string,
    name: string,
    exec: DbExecutor = this.db,
  ): Promise<SkillRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.name, name)));
    return row;
  }

  async insert(values: InsertSkill, exec: DbExecutor = this.db): Promise<SkillRow> {
    const [row] = await exec.insert(t.skills).values(values).returning();
    return row!;
  }

  async update(
    workspaceId: string,
    id: string,
    patch: UpdateSkill,
    exec: DbExecutor = this.db,
  ): Promise<SkillRow | undefined> {
    const [row] = await exec
      .update(t.skills)
      .set(patch)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .returning();
    return row;
  }

  /** Delete (links + versions cascade, R6). False when not in the workspace. */
  async deleteById(workspaceId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .returning({ id: t.skills.id });
    return rows.length > 0;
  }

  // ---- skill_versions --------------------------------------------------------
  // Callers resolve the skill through getById(workspaceId, …) first, so the
  // version rows below are only reached for a skill of the right workspace.

  async insertVersion(
    skillId: string,
    version: number,
    body: string,
    exec: DbExecutor = this.db,
    origin?: { changeNote: string; sourceFindingId: string },
  ): Promise<void> {
    await exec.insert(t.skillVersions).values({
      skillId,
      version,
      body,
      ...(origin ? { changeNote: origin.changeNote, sourceFindingId: origin.sourceFindingId } : {}),
    });
  }

  /** A finding of this workspace (review carries workspace_id); undefined otherwise. */
  async getFindingInWorkspace(
    workspaceId: string,
    findingId: string,
    exec: DbExecutor = this.db,
  ): Promise<FindingRow | undefined> {
    const [row] = await exec
      .select({ finding: t.findings })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
      .where(and(eq(t.reviews.workspaceId, workspaceId), eq(t.findings.id, findingId)));
    return row?.finding;
  }

  async listVersions(skillId: string): Promise<SkillVersionRow[]> {
    return this.db
      .select()
      .from(t.skillVersions)
      .where(eq(t.skillVersions.skillId, skillId))
      .orderBy(desc(t.skillVersions.version));
  }

  async getVersion(
    skillId: string,
    version: number,
    exec: DbExecutor = this.db,
  ): Promise<SkillVersionRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.skillVersions)
      .where(and(eq(t.skillVersions.skillId, skillId), eq(t.skillVersions.version, version)));
    return row;
  }
}
