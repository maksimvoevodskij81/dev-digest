import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { FindingRow } from '../../db/rows.js';

export type MultiRunRow = typeof t.multiAgentRuns.$inferSelect;
export type RunRow = typeof t.agentRuns.$inferSelect;

export interface FindingWithRun {
  finding: FindingRow;
  run: { id: string; agentId: string | null; source: 'local' | 'ci' };
}

/** Every query is scoped by workspaceId. */
export class MultiAgentRepository {
  constructor(private db: Db) {}

  async getMultiRun(workspaceId: string, id: string): Promise<MultiRunRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.multiAgentRuns)
      .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.id, id)));
    return row;
  }

  async latestForPr(workspaceId: string, prId: string): Promise<MultiRunRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.multiAgentRuns)
      .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.prId, prId)))
      .orderBy(desc(t.multiAgentRuns.ranAt), desc(t.multiAgentRuns.id))
      .limit(1);
    return row;
  }

  /** Stable order. Runs of one start share ran_at (one transaction), so id decides. */
  runsForMultiRun(workspaceId: string, multiRunId: string): Promise<RunRow[]> {
    return this.db
      .select()
      .from(t.agentRuns)
      .where(and(eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.multiAgentRunId, multiRunId)))
      .orderBy(asc(t.agentRuns.ranAt), asc(t.agentRuns.id));
  }

  /** Names of agents that still exist (workspace scoped). */
  async agentNames(workspaceId: string, agentIds: string[]): Promise<Record<string, string>> {
    if (!agentIds.length) return {};
    const rows = await this.db
      .select({ id: t.agents.id, name: t.agents.name })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), inArray(t.agents.id, agentIds)));
    return Object.fromEntries(rows.map((r) => [r.id, r.name]));
  }

  async findingsForRuns(workspaceId: string, runIds: string[]): Promise<FindingWithRun[]> {
    if (!runIds.length) return [];
    const rows = await this.db
      .select({
        finding: t.findings,
        runId: t.agentRuns.id,
        agentId: t.agentRuns.agentId,
        source: t.agentRuns.source,
      })
      .from(t.reviews)
      .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
      .innerJoin(t.agentRuns, eq(t.agentRuns.id, t.reviews.runId))
      .where(and(eq(t.reviews.workspaceId, workspaceId), inArray(t.reviews.runId, runIds)))
      .orderBy(asc(t.findings.file), asc(t.findings.startLine), asc(t.findings.id));
    return rows.map((r) => ({
      finding: r.finding,
      run: { id: r.runId, agentId: r.agentId, source: r.source },
    }));
  }

  /** ONE query: last `n` done local runs per agent, newest first. */
  async estimateSamples(workspaceId: string, agentIds: string[], n: number) {
    if (!agentIds.length) return [];
    const ranked = this.db
      .select({
        agent_id: t.agentRuns.agentId,
        status: t.agentRuns.status,
        duration_ms: t.agentRuns.durationMs,
        cost_usd: t.agentRuns.costUsd,
        ran_at: t.agentRuns.ranAt,
        rn: sql<number>`row_number() over (partition by ${t.agentRuns.agentId} order by ${t.agentRuns.ranAt} desc)`.as('rn'),
      })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          inArray(t.agentRuns.agentId, agentIds),
          eq(t.agentRuns.status, 'done'),
          eq(t.agentRuns.source, 'local'),
        ),
      )
      .as('ranked');
    const rows = await this.db
      .select()
      .from(ranked)
      .where(lte(ranked.rn, n))
      .orderBy(desc(ranked.ran_at));
    return rows.map((r) => ({
      agent_id: r.agent_id as string,
      status: r.status,
      duration_ms: r.duration_ms,
      cost_usd: r.cost_usd,
    }));
  }
}
