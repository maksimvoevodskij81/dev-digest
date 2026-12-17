import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { RunTrace } from '@devdigest/shared/contracts/trace.js';
import type { CiFailOn } from '@devdigest/shared';
import type { CiRunRow } from './ingest-helpers.js';

/** Either the Db or a transaction handle. */
type Executor = Pick<Db, 'select' | 'insert'>;

export interface GhaInstallation {
  id: string;
  agentId: string;
  repo: string;
  repositoryId: number | null;
  workflowPath: string | null;
  ciFailOn: CiFailOn;
  provider: string;
  model: string;
}

export interface InsertCiResult {
  workspaceId: string;
  installation: GhaInstallation;
  prId: string | null;
  prNumber: number | null;
  repositoryId: number;
  ghRunId: number;
  ghRunAttempt: number;
  commitSha: string;
  verdict: string | null;
  manifestVersion: string;
  model: string;
  ranAt: Date;
  status: string;
  findingsCount: number;
  blockers: number;
  durationMs: number | null;
  costUsd: number | null;
  githubUrl: string;
  trace: RunTrace;
}

const runColumns = {
  id: t.ciRuns.id,
  ciInstallationId: t.ciRuns.ciInstallationId,
  agentId: t.ciRuns.agentId,
  agentRunId: t.ciRuns.agentRunId,
  agentName: t.agents.name,
  prId: t.agentRuns.prId,
  repo: t.ciRuns.repo,
  commitSha: t.ciRuns.commitSha,
  ghRunAttempt: t.ciRuns.ghRunAttempt,
  verdict: t.ciRuns.verdict,
  durationMs: t.ciRuns.durationMs,
  manifestVersion: t.ciRuns.manifestVersion,
  model: t.ciRuns.model,
  prNumber: t.ciRuns.prNumber,
  ranAt: t.ciRuns.ranAt,
  status: t.ciRuns.status,
  findingsCount: t.ciRuns.findingsCount,
  costUsd: t.ciRuns.costUsd,
  githubUrl: t.ciRuns.githubUrl,
  source: t.ciRuns.source,
};

export class CiRunsRepository {
  constructor(private db: Db) {}

  /** Installations of every GitHub Actions target in the workspace, with the agent fields ingest needs. */
  async listGhaInstallations(workspaceId: string): Promise<GhaInstallation[]> {
    return this.db
      .select({
        id: t.ciInstallations.id,
        agentId: t.ciInstallations.agentId,
        repo: t.ciInstallations.repo,
        repositoryId: t.ciInstallations.repositoryId,
        workflowPath: t.ciInstallations.workflowPath,
        ciFailOn: t.agents.ciFailOn,
        provider: t.agents.provider,
        model: t.agents.model,
      })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.agents.id, t.ciInstallations.agentId))
      .where(and(eq(t.ciInstallations.workspaceId, workspaceId), eq(t.ciInstallations.targetType, 'gha')))
      .orderBy(t.ciInstallations.id);
  }

  async existsRun(workspaceId: string, repositoryId: number, ghRunId: number, attempt: number): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.ciRuns.id })
      .from(t.ciRuns)
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          eq(t.ciRuns.repositoryId, repositoryId),
          eq(t.ciRuns.ghRunId, ghRunId),
          eq(t.ciRuns.ghRunAttempt, attempt),
        ),
      )
      .limit(1);
    return !!row;
  }

  /** PR row id, or undefined when the PR was never imported. */
  async findPrId(workspaceId: string, repoFullName: string, prNumber: number): Promise<string | undefined> {
    const [row] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(
        and(
          eq(t.pullRequests.workspaceId, workspaceId),
          eq(t.repos.workspaceId, workspaceId),
          eq(t.repos.fullName, repoFullName),
          eq(t.pullRequests.number, prNumber),
        ),
      )
      .limit(1);
    return row?.id;
  }

  /** Writes agent_runs + run_traces + ci_runs. Call inside one transaction. */
  async insertCiResult(tx: Executor, r: InsertCiResult): Promise<{ agentRunId: string; ciRunId: string }> {
    const [run] = await tx
      .insert(t.agentRuns)
      .values({
        workspaceId: r.workspaceId,
        agentId: r.installation.agentId,
        prId: r.prId,
        ranAt: r.ranAt,
        provider: r.installation.provider,
        model: r.model,
        durationMs: r.durationMs,
        costUsd: r.costUsd,
        status: 'done',
        source: 'ci',
        findingsCount: r.findingsCount,
        blockers: r.blockers,
      })
      .returning({ id: t.agentRuns.id });
    await tx.insert(t.runTraces).values({ runId: run!.id, trace: r.trace });
    const [ci] = await tx
      .insert(t.ciRuns)
      .values({
        ciInstallationId: r.installation.id,
        workspaceId: r.workspaceId,
        agentId: r.installation.agentId,
        agentRunId: run!.id,
        repo: r.installation.repo,
        repositoryId: r.repositoryId,
        commitSha: r.commitSha,
        ghRunId: r.ghRunId,
        ghRunAttempt: r.ghRunAttempt,
        verdict: r.verdict,
        durationMs: r.durationMs,
        manifestVersion: r.manifestVersion,
        model: r.model,
        prNumber: r.prNumber,
        ranAt: r.ranAt,
        status: r.status,
        findingsCount: r.findingsCount,
        costUsd: r.costUsd,
        githubUrl: r.githubUrl,
        source: 'ci',
      })
      .returning({ id: t.ciRuns.id });
    return { agentRunId: run!.id, ciRunId: ci!.id };
  }

  /** Newest first; `id` breaks ties so offset paging never repeats or skips rows. */
  async listRuns(
    workspaceId: string,
    q: { repo?: string; agent_id?: string; offset: number; limit: number },
  ): Promise<CiRunRow[]> {
    const where: SQL[] = [eq(t.ciRuns.workspaceId, workspaceId)];
    if (q.repo) where.push(eq(t.ciRuns.repo, q.repo));
    if (q.agent_id) where.push(eq(t.ciRuns.agentId, q.agent_id));
    return this.runQuery()
      .where(and(...where))
      .orderBy(sql`${t.ciRuns.ranAt} desc nulls last`, desc(t.ciRuns.id))
      .offset(q.offset)
      .limit(q.limit);
  }

  async getRun(workspaceId: string, id: string): Promise<CiRunRow | undefined> {
    const [row] = await this.runQuery()
      .where(and(eq(t.ciRuns.workspaceId, workspaceId), eq(t.ciRuns.id, id)))
      .limit(1);
    return row;
  }

  private runQuery() {
    return this.db
      .select(runColumns)
      .from(t.ciRuns)
      .leftJoin(t.agents, eq(t.agents.id, t.ciRuns.agentId))
      .leftJoin(t.agentRuns, eq(t.agentRuns.id, t.ciRuns.agentRunId));
  }
}
