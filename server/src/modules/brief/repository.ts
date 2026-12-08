import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * PR Brief data-access. Owns `pr_brief` (one row per PR, `json` = `{ brief, meta }`).
 * The read is scoped by workspace AND PR id (via `pull_requests`). No parsing or
 * business rules here: validation of the stored json lives in helpers (`parseCached`).
 */
export class BriefRepository {
  constructor(private db: Db) {}

  /** Raw cached json for the PR, or undefined when none / PR is in another workspace. */
  async getCached(workspaceId: string, prId: string): Promise<unknown | undefined> {
    const [row] = await this.db
      .select({ json: t.prBrief.json })
      .from(t.prBrief)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prBrief.prId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.prBrief.prId, prId)))
      .limit(1);
    return row?.json;
  }

  /** Insert or replace the cached json for the PR (one row per PR). */
  async upsert(prId: string, json: unknown): Promise<void> {
    await this.db
      .insert(t.prBrief)
      .values({ prId, json })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { json } });
  }
}
