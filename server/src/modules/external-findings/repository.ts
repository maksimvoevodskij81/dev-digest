import { and, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import type { Db, DbTx } from '../../db/client.js';
import * as t from '../../db/schema.js';
import {
  ExternalReviewSources,
  EXTERNAL_SOURCE_DEVDIGEST,
  type ExternalImportResult,
  type ExternalReviewSource,
} from '@devdigest/shared/contracts/external-findings.js';
import { EXTERNAL_CATEGORY, EXTERNAL_CONFIDENCE, EXTERNAL_SEVERITY } from './constants.js';
import type { ExistingExternal, ImportPlan } from './helpers.js';

/** Stored external finding plus the review it lives in. */
export interface StoredExternal extends ExistingExternal {
  reviewId: string;
  source: string;
}

export interface ImportStateInput {
  lastAttemptAt: Date;
  /** `undefined` = keep the stored value. */
  lastSuccessAt?: Date | null;
  lastError?: string | null;
  lastResult?: ExternalImportResult | null;
}

export type ImportStateRow = typeof t.prExternalImports.$inferSelect;

/**
 * External-comment import data access (workspace scoped). Only storage: the decision of what to
 * insert, update or flag is made by the pure `planImport` in helpers.
 */
export class ExternalFindingsRepository {
  constructor(private db: Db) {}

  /** PR with its repo, or undefined when the PR is not in this workspace. */
  async getPullWithRepo(workspaceId: string, prId: string) {
    const [row] = await this.db
      .select({ pr: t.pullRequests, repo: t.repos })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)))
      .limit(1);
    return row;
  }

  /** Source map from settings `external_review_sources`; `null` when missing or invalid (the default is chosen in helpers). */
  async getSources(workspaceId: string): Promise<ExternalReviewSource[] | null> {
    const [row] = await this.db
      .select({ value: t.settings.value })
      .from(t.settings)
      .where(and(eq(t.settings.workspaceId, workspaceId), eq(t.settings.key, 'external_review_sources')))
      .limit(1);
    if (!row) return null;
    const parsed = ExternalReviewSources.safeParse(row.value);
    return parsed.success ? parsed.data : null;
  }

  /** Take the per-PR advisory lock for the rest of `tx`: imports of one PR run one by one. */
  async lockImport(tx: Db | DbTx, prId: string): Promise<void> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ext-import:${prId}`}))`);
  }

  /** All imported (non-devdigest) findings of the PR. */
  async findExternalFindings(tx: Db | DbTx, workspaceId: string, prId: string): Promise<StoredExternal[]> {
    const rows = await tx
      .select({ f: t.findings, reviewId: t.reviews.id, reviewSource: t.reviews.source })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
      .where(
        and(
          eq(t.reviews.workspaceId, workspaceId),
          eq(t.reviews.prId, prId),
          ne(t.reviews.source, EXTERNAL_SOURCE_DEVDIGEST),
          isNotNull(t.findings.externalId),
        ),
      );
    return rows.map(({ f, reviewId, reviewSource }) => ({
      id: f.id,
      externalId: f.externalId as number,
      title: f.title,
      rationale: f.rationale,
      file: f.file,
      startLine: f.startLine,
      endLine: f.endLine,
      htmlUrl: f.htmlUrl,
      edited: f.edited,
      outdated: f.outdated,
      deletedOnGithub: f.deletedOnGithub,
      bodyCut: f.bodyCut,
      bodyHash: f.bodyHash,
      reviewId,
      source: reviewSource,
    }));
  }

  /** The one review of (PR, source); created on first use. Returns its id. */
  async upsertReview(tx: Db | DbTx, workspaceId: string, prId: string, source: string): Promise<string> {
    const [row] = await tx
      .insert(t.reviews)
      .values({ workspaceId, prId, kind: 'review', source, agentId: null, runId: null, verdict: null, score: null })
      .onConflictDoUpdate({
        target: [t.reviews.prId, t.reviews.source],
        targetWhere: sql`${t.reviews.source} <> 'devdigest'`,
        // no-op update so RETURNING gives the existing row
        set: { source },
      })
      .returning({ id: t.reviews.id });
    return row!.id;
  }

  /**
   * Write a plan into one review: inserts (idempotent on `(review_id, external_id)`), patches by id,
   * deleted flags. Accept/dismiss columns are never written. `authors` maps external id -> login.
   */
  async applyPlan(
    tx: Db | DbTx,
    reviewId: string,
    source: string,
    plan: Pick<ImportPlan, 'inserts' | 'updates' | 'flagDeleted'>,
    authors: ReadonlyMap<number, string>,
  ): Promise<void> {
    if (plan.inserts.length > 0) {
      await tx
        .insert(t.findings)
        .values(
          plan.inserts.map((f) => ({
            reviewId,
            file: f.file,
            startLine: f.startLine,
            endLine: f.endLine,
            severity: EXTERNAL_SEVERITY,
            category: EXTERNAL_CATEGORY,
            title: f.title,
            rationale: f.rationale,
            confidence: EXTERNAL_CONFIDENCE,
            source,
            externalId: f.externalId,
            htmlUrl: f.htmlUrl,
            author: authors.get(f.externalId) ?? null,
            outdated: f.outdated,
            bodyCut: f.bodyCut,
            bodyHash: f.bodyHash,
          })),
        )
        .onConflictDoUpdate({
          target: [t.findings.reviewId, t.findings.externalId],
          targetWhere: sql`${t.findings.externalId} IS NOT NULL`,
          set: {
            file: sql`excluded.file`,
            startLine: sql`excluded.start_line`,
            endLine: sql`excluded.end_line`,
            title: sql`excluded.title`,
            rationale: sql`excluded.rationale`,
            htmlUrl: sql`excluded.html_url`,
            outdated: sql`excluded.outdated`,
            bodyCut: sql`excluded.body_cut`,
            bodyHash: sql`excluded.body_hash`,
          },
        });
    }
    for (const u of plan.updates) {
      if (Object.keys(u.patch).length === 0) continue;
      await tx
        .update(t.findings)
        .set(u.patch)
        .where(and(eq(t.findings.id, u.id), eq(t.findings.reviewId, reviewId)));
    }
    if (plan.flagDeleted.length > 0) {
      await tx
        .update(t.findings)
        .set({ deletedOnGithub: true })
        .where(and(inArray(t.findings.id, plan.flagDeleted), eq(t.findings.reviewId, reviewId)));
    }
  }

  /** Stored import state of a PR, or undefined (PR in another workspace counts as none). */
  async getState(workspaceId: string, prId: string, exec: Db | DbTx = this.db): Promise<ImportStateRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.prExternalImports)
      .where(and(eq(t.prExternalImports.workspaceId, workspaceId), eq(t.prExternalImports.prId, prId)))
      .limit(1);
    return row;
  }

  /** Upsert the PR's state. A `undefined` field keeps the stored value (a failure keeps last success). */
  async saveState(workspaceId: string, prId: string, input: ImportStateInput, exec: Db | DbTx = this.db): Promise<void> {
    const set: Partial<typeof t.prExternalImports.$inferInsert> = { lastAttemptAt: input.lastAttemptAt };
    if (input.lastSuccessAt !== undefined) set.lastSuccessAt = input.lastSuccessAt;
    if (input.lastError !== undefined) set.lastError = input.lastError;
    if (input.lastResult !== undefined) set.lastResult = input.lastResult;
    await exec
      .insert(t.prExternalImports)
      .values({
        prId,
        workspaceId,
        lastAttemptAt: input.lastAttemptAt,
        lastSuccessAt: input.lastSuccessAt ?? null,
        lastError: input.lastError ?? null,
        lastResult: input.lastResult ?? null,
      })
      .onConflictDoUpdate({
        target: t.prExternalImports.prId,
        set,
        setWhere: eq(t.prExternalImports.workspaceId, workspaceId),
      });
  }

  /** Stored states of the given PRs (PRs without a state are absent). */
  async listStates(workspaceId: string, prIds: string[]): Promise<ImportStateRow[]> {
    if (prIds.length === 0) return [];
    return this.db
      .select()
      .from(t.prExternalImports)
      .where(and(eq(t.prExternalImports.workspaceId, workspaceId), inArray(t.prExternalImports.prId, prIds)));
  }
}
