import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, max, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { COUNTED_STATUSES, TREND_RUNS } from './constants.js';

export interface PerfPeriod {
  from: Date;
  to: Date;
}
export interface AgentRunStats {
  agentId: string;
  runs: number;
  unsuccessful: number;
  pricedRuns: number;
  totalCost: number | null;
  avgLatencyMs: number | null;
  lastRunAt: Date | null;
}
export interface AgentFindingStats {
  agentId: string;
  total: number;
  accepted: number;
  dismissed: number;
  critical: number;
  warning: number;
  suggestion: number;
}

/** SQL only. Every query is scoped by workspaceId; runs and findings are aggregated apart so a join never multiplies cost. */
export class AgentPerformanceRepository {
  constructor(private db: Db) {}

  /** Runs that count: in the period, status done/failed/cancelled, agent still exists. */
  private counted(workspaceId: string, p: PerfPeriod, agentId?: string) {
    const r = t.agentRuns;
    return and(
      eq(r.workspaceId, workspaceId),
      isNotNull(r.agentId),
      inArray(r.status, [...COUNTED_STATUSES]),
      gte(r.ranAt, p.from),
      lt(r.ranAt, p.to),
      agentId ? eq(r.agentId, agentId) : undefined,
    );
  }

  async listAgents(workspaceId: string, agentId?: string) {
    return this.db
      .select({ id: t.agents.id, name: t.agents.name, provider: t.agents.provider, model: t.agents.model })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), agentId ? eq(t.agents.id, agentId) : undefined))
      .orderBy(asc(t.agents.name));
  }

  async runStats(workspaceId: string, p: PerfPeriod, agentId?: string): Promise<AgentRunStats[]> {
    const r = t.agentRuns;
    const rows = await this.db
      .select({
        agentId: r.agentId,
        runs: sql<number>`count(*)::int`,
        unsuccessful: sql<number>`(count(*) filter (where ${r.status} in ('failed','cancelled')))::int`,
        pricedRuns: sql<number>`count(${r.costUsd})::int`,
        totalCost: sql<number | null>`sum(${r.costUsd})`,
        avgLatencyMs: sql<number | null>`(avg(${r.durationMs}) filter (where ${r.durationMs} > 0))::float8`,
        lastRunAt: max(r.ranAt),
      })
      .from(r)
      .where(this.counted(workspaceId, p, agentId))
      .groupBy(r.agentId);
    return rows.map((x) => ({ ...x, agentId: x.agentId! }));
  }

  async costByModel(workspaceId: string, p: PerfPeriod, agentId?: string) {
    const r = t.agentRuns;
    return this.db
      .select({ model: r.model, cost: sql<number>`sum(${r.costUsd})` })
      .from(r)
      .where(and(this.counted(workspaceId, p, agentId), isNotNull(r.costUsd)))
      .groupBy(r.model);
  }

  async findingStats(workspaceId: string, p: PerfPeriod, agentId?: string): Promise<AgentFindingStats[]> {
    const r = t.agentRuns;
    const f = t.findings;
    const rows = await this.db
      .select({
        agentId: r.agentId,
        total: sql<number>`count(${f.id})::int`,
        accepted: sql<number>`(count(*) filter (where ${f.acceptedAt} is not null))::int`,
        dismissed: sql<number>`(count(*) filter (where ${f.dismissedAt} is not null))::int`,
        critical: sql<number>`(count(*) filter (where ${f.severity} = 'CRITICAL'))::int`,
        warning: sql<number>`(count(*) filter (where ${f.severity} = 'WARNING'))::int`,
        suggestion: sql<number>`(count(*) filter (where ${f.severity} = 'SUGGESTION'))::int`,
      })
      .from(r)
      .innerJoin(t.reviews, and(eq(t.reviews.runId, r.id), eq(t.reviews.workspaceId, workspaceId)))
      .innerJoin(f, eq(f.reviewId, t.reviews.id))
      .where(this.counted(workspaceId, p, agentId))
      .groupBy(r.agentId);
    return rows.map((x) => ({ ...x, agentId: x.agentId! }));
  }

  /** findings_count of the last TREND_RUNS done runs per agent, oldest to newest. */
  async trends(workspaceId: string, p: PerfPeriod, agentId?: string) {
    const r = t.agentRuns;
    const ranked = this.db
      .select({
        agentId: r.agentId,
        findingsCount: r.findingsCount,
        rn: sql<number>`row_number() over (partition by ${r.agentId} order by ${r.ranAt} desc, ${r.id} desc)`.as('rn'),
      })
      .from(r)
      .where(and(this.counted(workspaceId, p, agentId), eq(r.status, 'done')))
      .as('ranked');
    const rows = await this.db
      .select({ agentId: ranked.agentId, findingsCount: ranked.findingsCount })
      .from(ranked)
      .where(lte(ranked.rn, TREND_RUNS))
      .orderBy(desc(ranked.rn));
    return rows.map((x) => ({ agentId: x.agentId!, findingsCount: x.findingsCount ?? 0 }));
  }
}
