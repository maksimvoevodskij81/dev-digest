import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db, DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * Conventions data access: `conventions` + `convention_scans` (+ a scoped read
 * of `repos`). Every query is scoped by `workspaceId`. Write methods take an
 * optional executor so the service can run them in one transaction.
 */

export type ConventionRow = typeof t.conventions.$inferSelect;
export type ConventionScanRow = typeof t.conventionScans.$inferSelect;
export type ConventionRepoRow = Pick<
  typeof t.repos.$inferSelect,
  'id' | 'workspaceId' | 'owner' | 'name' | 'fullName' | 'clonePath'
>;
export type ConventionStatusValue = ConventionRow['status'];

export interface InsertConvention {
  workspaceId: string;
  repoId: string;
  category: string;
  rule: string;
  evidencePath: string;
  evidenceSnippet: string;
  evidenceLineStart: number;
  evidenceLineEnd: number;
  confidence: number;
}

export interface UpdateConvention {
  rule?: string;
  status?: ConventionStatusValue;
  accepted?: boolean;
  updatedAt: Date;
}

export interface UpsertScan {
  repoId: string;
  workspaceId: string;
  sampleCount: number;
  keptCount: number;
  droppedCount: number;
  model: string;
}

export class ConventionsRepository {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<ConventionRepoRow | undefined> {
    const [row] = await this.db
      .select({
        id: t.repos.id,
        workspaceId: t.repos.workspaceId,
        owner: t.repos.owner,
        name: t.repos.name,
        fullName: t.repos.fullName,
        clonePath: t.repos.clonePath,
      })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  async listByRepo(
    workspaceId: string,
    repoId: string,
    exec: DbExecutor = this.db,
  ): Promise<ConventionRow[]> {
    return exec
      .select()
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.repoId, repoId)));
  }

  async listByStatus(
    workspaceId: string,
    repoId: string,
    statuses: ConventionStatusValue[],
    exec: DbExecutor = this.db,
  ): Promise<ConventionRow[]> {
    return exec
      .select()
      .from(t.conventions)
      .where(
        and(
          eq(t.conventions.workspaceId, workspaceId),
          eq(t.conventions.repoId, repoId),
          inArray(t.conventions.status, statuses),
        ),
      );
  }

  /** Transaction-scoped advisory lock: concurrent scans of one repo run one after another. */
  async lockRepoForScan(repoId: string, exec: DbExecutor): Promise<void> {
    await exec.execute(sql`select pg_advisory_xact_lock(hashtext(${'conventions:' + repoId}))`);
  }

  async deletePending(workspaceId: string, repoId: string, exec: DbExecutor = this.db): Promise<void> {
    await exec
      .delete(t.conventions)
      .where(
        and(
          eq(t.conventions.workspaceId, workspaceId),
          eq(t.conventions.repoId, repoId),
          eq(t.conventions.status, 'pending'),
        ),
      );
  }

  async insertMany(rows: InsertConvention[], exec: DbExecutor = this.db): Promise<void> {
    if (rows.length === 0) return;
    await exec.insert(t.conventions).values(rows.map((r) => ({ ...r, status: 'pending' as const })));
  }

  async update(
    workspaceId: string,
    id: string,
    patch: UpdateConvention,
    exec: DbExecutor = this.db,
  ): Promise<ConventionRow | undefined> {
    const [row] = await exec
      .update(t.conventions)
      .set(patch)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.id, id)))
      .returning();
    return row;
  }

  async getScan(
    workspaceId: string,
    repoId: string,
    exec: DbExecutor = this.db,
  ): Promise<ConventionScanRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.conventionScans)
      .where(and(eq(t.conventionScans.workspaceId, workspaceId), eq(t.conventionScans.repoId, repoId)));
    return row;
  }

  async upsertScan(values: UpsertScan, exec: DbExecutor = this.db): Promise<void> {
    const scannedAt = new Date();
    await exec
      .insert(t.conventionScans)
      .values({ ...values, scannedAt })
      .onConflictDoUpdate({
        target: t.conventionScans.repoId,
        set: {
          workspaceId: values.workspaceId,
          scannedAt,
          sampleCount: values.sampleCount,
          keptCount: values.keptCount,
          droppedCount: values.droppedCount,
          model: values.model,
        },
      });
  }
}
