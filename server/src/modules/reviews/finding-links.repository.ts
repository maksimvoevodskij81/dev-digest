import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

export interface EvalCaseLinkRow {
  findingId: string;
  id: string;
  ownerKind: 'skill' | 'agent';
  ownerId: string;
}

export interface SkillNoteLinkRow {
  findingId: string;
  skillId: string;
  skillName: string;
  version: number;
}

/** Read-only joins: which findings of a PR already led to an eval case or a skill note. */
export class FindingLinksRepository {
  constructor(private db: Db) {}

  async findingIdsForPull(workspaceId: string, prId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: t.findings.id })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.findings.reviewId, t.reviews.id))
      .where(and(eq(t.reviews.workspaceId, workspaceId), eq(t.reviews.prId, prId)));
    return rows.map((r) => r.id);
  }

  async evalCases(workspaceId: string, findingIds: string[]): Promise<EvalCaseLinkRow[]> {
    if (findingIds.length === 0) return [];
    const rows = await this.db
      .select({
        findingId: t.evalCases.sourceFindingId,
        id: t.evalCases.id,
        ownerKind: t.evalCases.ownerKind,
        ownerId: t.evalCases.ownerId,
      })
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, workspaceId),
          inArray(t.evalCases.sourceFindingId, findingIds),
        ),
      )
      .orderBy(desc(t.evalCases.createdAt));
    return rows.flatMap((r) => (r.findingId ? [{ ...r, findingId: r.findingId }] : []));
  }

  async skillNotes(workspaceId: string, findingIds: string[]): Promise<SkillNoteLinkRow[]> {
    if (findingIds.length === 0) return [];
    const rows = await this.db
      .select({
        findingId: t.skillVersions.sourceFindingId,
        skillId: t.skills.id,
        skillName: t.skills.name,
        version: t.skillVersions.version,
      })
      .from(t.skillVersions)
      .innerJoin(t.skills, eq(t.skillVersions.skillId, t.skills.id))
      .where(
        and(
          eq(t.skills.workspaceId, workspaceId),
          inArray(t.skillVersions.sourceFindingId, findingIds),
        ),
      )
      .orderBy(desc(t.skillVersions.createdAt), desc(t.skillVersions.version));
    return rows.flatMap((r) => (r.findingId ? [{ ...r, findingId: r.findingId }] : []));
  }
}
