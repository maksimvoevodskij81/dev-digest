import { and, asc, desc, eq, inArray, isNull, lt, lte, gte, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db, DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { AgentRow, AgentVersionRow, SkillRow } from '../../db/rows.js';
import type { EvalOwnerKind } from '@devdigest/shared';
import { sourceReposOf } from './helpers.js';

/**
 * Eval data-access. Infrastructure only: no business rules (no status defaults, no 409/422
 * decisions). Every method is scoped by `workspaceId`; methods that take `exec` run inside the
 * caller's transaction. List / trend / dashboard queries project summary columns and NEVER
 * select the big `frozen_cases` / `config` jsonb columns. Results are read only through a
 * workspace-scoped run join (`eval_run_results` has no workspace column).
 */

export type EvalCaseRow = typeof t.evalCases.$inferSelect;
export type EvalCaseInsert = Omit<typeof t.evalCases.$inferInsert, 'id' | 'createdAt' | 'updatedAt'>;
export type EvalCasePatch = Partial<
  Pick<
    EvalCaseRow,
    'name' | 'status' | 'inputDiff' | 'inputFiles' | 'inputMeta' | 'expectedOutput' | 'notes' | 'source'
  >
>;
export type EvalRunRow = typeof t.evalRuns.$inferSelect;
export type EvalRunInsert = Omit<typeof t.evalRuns.$inferInsert, 'id' | 'startedAt'>;
export type EvalRunResultRow = typeof t.evalRunResults.$inferSelect;
export type EvalRunResultInsert = Omit<typeof t.evalRunResults.$inferInsert, 'id'>;

export interface OwnerRef {
  kind: EvalOwnerKind;
  id: string;
}

/** A run row without the heavy jsonb columns, plus the owner's current name. */
export type EvalRunSummaryRow = Omit<EvalRunRow, 'frozenCases' | 'config'> & {
  ownerName: string | null;
  hostAgent: HostAgentRef;
};
/** A run row with everything (detail view only). */
export type EvalRunDetailRow = EvalRunRow & {
  ownerName: string | null;
  hostAgent: HostAgentRef;
  /** Only when cost_usd is null: the reported part of the cost and how many executions had none. */
  costKnownUsd?: number | null;
  costUnknownExecutions?: number | null;
};

/**
 * Host agent of a SKILL run (null/null for agent runs). `id` = frozen `host_agent_id`, else the
 * legacy `config->>'agent_id'`; `name` = frozen `host_agent_name`, else the live agent name
 * (null when that agent was deleted).
 */
export interface HostAgentRef {
  id: string | null;
  name: string | null;
}

export type EvalBatchRow = typeof t.evalBatches.$inferSelect;
export type EvalBatchInsert = Omit<typeof t.evalBatches.$inferInsert, 'id' | 'createdAt' | 'finishedAt'>;
export type EvalBatchItemRow = typeof t.evalBatchItems.$inferSelect;
export type EvalBatchItemInsert = Omit<typeof t.evalBatchItems.$inferInsert, 'id'>;

/** One finished priced run, for estimates. Heavy jsonb columns are never selected. */
export interface EstimateHistoryRow {
  runId: string;
  ownerKind: EvalOwnerKind;
  ownerId: string;
  model: string | null;
  scope: string;
  trials: number;
  arms: number;
  costUsd: number | null;
  durationMs: number | null;
  /** Aggregated run metrics (carries the case count); `unknown`, parsed by the pure layer. */
  metrics: unknown;
  startedAt: Date;
  /** 1 = newest run of this owner on this model. */
  ownerRank: number;
  /** 1 = newest run on this model in the workspace. */
  modelRank: number;
}

export interface RunAllLinkedAgent {
  id: string;
  name: string;
  provider: AgentRow['provider'];
}

export interface RunAllCandidate {
  kind: EvalOwnerKind;
  id: string;
  name: string;
  enabled: boolean;
  /** Agent: its own provider/model. Skill: null (the host decides). */
  provider: AgentRow['provider'] | null;
  model: string | null;
  casesActive: number;
  /** Skill only, ordered by agent name. */
  linkedAgents: RunAllLinkedAgent[];
  /** Skill only: host id of the skill's latest run of any status/scope, or null. */
  latestRunHostId: string | null;
}

export interface DashboardSkillRows {
  skill: Pick<SkillRow, 'id' | 'name' | 'enabled'>;
  casesActive: number;
  /** Latest finished (done/partial) run of any scope. */
  lastRun: EvalRunSummaryRow | undefined;
  /** Latest finished FULL run with `arms = 2`. */
  lastFull: EvalRunSummaryRow | undefined;
}

export interface TrendRow {
  id: string;
  status: EvalRunRow['status'];
  startedAt: Date;
  datasetVersion: number;
  promptVersionLabel: string | null;
  model: string | null;
  metrics: unknown;
  trials: number;
  costUsd: number | null;
}

export interface LinkedSkillSnapshot {
  skill: SkillRow;
  order: number;
}

export interface RunSnapshot {
  datasetVersion: number;
  /** Active cases only, ordered by name; optionally limited to `caseIds`. */
  cases: EvalCaseRow[];
  /** Agent under test (agent owner) or the host agent (skill owner). */
  agent: AgentRow | undefined;
  agentVersion: AgentVersionRow | undefined;
  /** Enabled skills linked to `agent`, in link order, with bodies. */
  linkedSkills: LinkedSkillSnapshot[];
  /** Skill under test (skill owner only). */
  skill: SkillRow | undefined;
  /**
   * Skill owner: the host agent links the skill, with NO `skills.enabled` filter (a disabled skill
   * can still be evaluated, P-44). False for agent owners or when there is no host.
   */
  hostLinksSkill: boolean;
  /** Live name of the host agent (the service freezes it into the run). */
  hostAgentName: string | undefined;
}

export interface LastResultRow {
  caseId: string;
  runId: string;
  runStartedAt: Date;
  trial: number;
  outcome: EvalRunResultRow['outcome'];
  recall: number | null;
  precision: number | null;
  groundingPassRate: number | null;
  pass: boolean | null;
  error: string | null;
  gotFindings: number;
}

export interface DashboardAgentRows {
  agent: Pick<AgentRow, 'id' | 'name' | 'model' | 'enabled'>;
  casesActive: number;
  /** Newest first, full done/partial runs, at most 10; `[0]` is the last full run. */
  runs: EvalRunSummaryRow[];
}

const FULL_FINISHED = ['done', 'partial'] as const;
const ACTIVE_STATUSES = ['queued', 'running'] as const;

const ownerNameExpr = sql<string | null>`coalesce(${t.agents.name}, ${t.skills.name})`;

// Live host agent (skill runs only): joined by the frozen id, else the legacy config agent id.
const hostAgents = alias(t.agents, 'host_agents');
const hostIdExpr = sql<string | null>`case when ${t.evalRuns.ownerKind} = 'skill' then coalesce(${t.evalRuns.hostAgentId}, (${t.evalRuns.config}->>'agent_id')::uuid) end`;
const hostNameExpr = sql<string | null>`case when ${t.evalRuns.ownerKind} = 'skill' then coalesce(${t.evalRuns.hostAgentName}, ${hostAgents.name}) end`;
const hostAgentCols = { id: hostIdExpr, name: hostNameExpr };

// Run cost lower bound (only when cost_usd is null): factories, because an aliased sql chunk can
// not be reused unaliased in getRun.
const costKnownExpr = () =>
  sql<number | null>`case when ${t.evalRuns.costUsd} is null then (select sum(${t.evalRunResults.costUsd}) from ${t.evalRunResults} where ${t.evalRunResults.runId} = ${t.evalRuns.id}) end`;
const costUnknownExpr = () =>
  sql<number | null>`case when ${t.evalRuns.costUsd} is null then (select count(*)::int from ${t.evalRunResults} where ${t.evalRunResults.runId} = ${t.evalRuns.id} and ${t.evalRunResults.costUsd} is null) end`;

const summaryCols = {
  id: t.evalRuns.id,
  workspaceId: t.evalRuns.workspaceId,
  ownerKind: t.evalRuns.ownerKind,
  ownerId: t.evalRuns.ownerId,
  agentId: t.evalRuns.agentId,
  skillId: t.evalRuns.skillId,
  status: t.evalRuns.status,
  scope: t.evalRuns.scope,
  trials: t.evalRuns.trials,
  datasetVersion: t.evalRuns.datasetVersion,
  caseIds: t.evalRuns.caseIds,
  model: t.evalRuns.model,
  provider: t.evalRuns.provider,
  promptVersionLabel: t.evalRuns.promptVersionLabel,
  metrics: t.evalRuns.metrics,
  costUsd: t.evalRuns.costUsd,
  // Only when the run cost is unknown: the reported part (lower bound) and how many executions had
  // no cost. Correlated subqueries on the (run_id, ...) unique index; aliased so the columns also
  // work inside the ranked subquery below.
  costKnownUsd: costKnownExpr().as('cost_known_usd'),
  costUnknownExecutions: costUnknownExpr().as('cost_unknown_executions'),
  durationMs: t.evalRuns.durationMs,
  startedAt: t.evalRuns.startedAt,
  finishedAt: t.evalRuns.finishedAt,
  error: t.evalRuns.error,
  arms: t.evalRuns.arms,
  batchId: t.evalRuns.batchId,
  hostAgentId: t.evalRuns.hostAgentId,
  hostAgentName: t.evalRuns.hostAgentName,
  estimatedCostUsd: t.evalRuns.estimatedCostUsd,
  estimatedDurationMs: t.evalRuns.estimatedDurationMs,
  skillDisabledAtStart: t.evalRuns.skillDisabledAtStart,
  pairing: t.evalRuns.pairing,
};

function ownerFks(owner: OwnerRef): { agentId: string | null; skillId: string | null } {
  return owner.kind === 'agent' ? { agentId: owner.id, skillId: null } : { agentId: null, skillId: owner.id };
}

export class EvalRepository {
  constructor(private db: Db) {}

  /** Distinct non-null `source.repo` (owner/name) of the owner's active cases (work-profile context). */
  async caseSourceRepos(ws: string, owner: OwnerRef, caseIds?: string[]): Promise<string[]> {
    const repo = sql<string | null>`${t.evalCases.source}->>'repo'`;
    const kind = sql<string | null>`${t.evalCases.source}->>'kind'`;
    const where = [this.ownerCaseWhere(ws, owner), eq(t.evalCases.status, 'active')];
    if (caseIds && caseIds.length > 0) where.push(inArray(t.evalCases.id, caseIds));
    const rows = await this.db.selectDistinct({ repo, kind }).from(t.evalCases).where(and(...where));
    return sourceReposOf(rows.map((r) => ({ source: { repo: r.repo, kind: r.kind } })));
  }

  private ownerCaseWhere(ws: string, owner: OwnerRef) {
    return and(
      eq(t.evalCases.workspaceId, ws),
      eq(t.evalCases.ownerKind, owner.kind),
      eq(t.evalCases.ownerId, owner.id),
    );
  }

  private ownerRunWhere(ws: string, owner: OwnerRef) {
    return and(
      eq(t.evalRuns.workspaceId, ws),
      eq(t.evalRuns.ownerKind, owner.kind),
      eq(t.evalRuns.ownerId, owner.id),
    );
  }

  /** Run summary select: owner name + host agent via left joins, heavy columns excluded. */
  private summarySelect(exec: DbExecutor) {
    return exec
      .select({ ...summaryCols, ownerName: ownerNameExpr, hostAgent: hostAgentCols })
      .from(t.evalRuns)
      .leftJoin(t.agents, eq(t.evalRuns.agentId, t.agents.id))
      .leftJoin(t.skills, eq(t.evalRuns.skillId, t.skills.id))
      .leftJoin(
        hostAgents,
        and(eq(hostAgents.workspaceId, t.evalRuns.workspaceId), sql`${hostAgents.id} = ${hostIdExpr}`),
      );
  }

  // ---- owner / lock --------------------------------------------------------

  /** Owner display name inside the workspace, or undefined when it is not in this workspace. */
  async ownerName(ws: string, owner: OwnerRef, exec: DbExecutor = this.db): Promise<string | undefined> {
    if (owner.kind === 'agent') {
      const [row] = await exec
        .select({ name: t.agents.name })
        .from(t.agents)
        .where(and(eq(t.agents.workspaceId, ws), eq(t.agents.id, owner.id)));
      return row?.name;
    }
    const [row] = await exec
      .select({ name: t.skills.name })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, ws), eq(t.skills.id, owner.id)));
    return row?.name;
  }

  /**
   * Create the owner's counter row if missing, then `SELECT ... FOR UPDATE` it. Concurrent writers
   * for the same owner serialize here. Returns the current dataset version.
   */
  async lockOwner(tx: DbExecutor, ws: string, owner: OwnerRef): Promise<number> {
    await tx
      .insert(t.evalDatasets)
      .values({ workspaceId: ws, ownerKind: owner.kind, ownerId: owner.id, ...ownerFks(owner) })
      .onConflictDoNothing();
    const [row] = await tx
      .select({ version: t.evalDatasets.version })
      .from(t.evalDatasets)
      .where(
        and(
          eq(t.evalDatasets.workspaceId, ws),
          eq(t.evalDatasets.ownerKind, owner.kind),
          eq(t.evalDatasets.ownerId, owner.id),
        ),
      )
      .for('update');
    return row!.version;
  }

  /** Read-only dataset version; 0 when the owner has no counter row yet. No lock, no insert. */
  async getDatasetVersion(ws: string, owner: OwnerRef): Promise<number> {
    const [row] = await this.db
      .select({ version: t.evalDatasets.version })
      .from(t.evalDatasets)
      .where(
        and(
          eq(t.evalDatasets.workspaceId, ws),
          eq(t.evalDatasets.ownerKind, owner.kind),
          eq(t.evalDatasets.ownerId, owner.id),
        ),
      );
    return row?.version ?? 0;
  }

  /** Add 1 to the dataset version (caller holds the lock). Returns the new version. */
  async bumpDatasetVersion(tx: DbExecutor, ws: string, owner: OwnerRef): Promise<number> {
    const [row] = await tx
      .update(t.evalDatasets)
      .set({ version: sql`${t.evalDatasets.version} + 1` })
      .where(
        and(
          eq(t.evalDatasets.workspaceId, ws),
          eq(t.evalDatasets.ownerKind, owner.kind),
          eq(t.evalDatasets.ownerId, owner.id),
        ),
      )
      .returning({ version: t.evalDatasets.version });
    return row!.version;
  }

  // ---- cases ---------------------------------------------------------------

  async listCases(ws: string, owner: OwnerRef, exec: DbExecutor = this.db): Promise<EvalCaseRow[]> {
    return exec
      .select()
      .from(t.evalCases)
      .where(this.ownerCaseWhere(ws, owner))
      .orderBy(asc(t.evalCases.name));
  }

  async getCase(ws: string, id: string, exec: DbExecutor = this.db): Promise<EvalCaseRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)));
    return row;
  }

  async insertCase(input: EvalCaseInsert, exec: DbExecutor = this.db): Promise<EvalCaseRow> {
    const [row] = await exec.insert(t.evalCases).values(input).returning();
    return row!;
  }

  async updateCase(
    ws: string,
    id: string,
    patch: EvalCasePatch,
    exec: DbExecutor = this.db,
  ): Promise<EvalCaseRow | undefined> {
    const [row] = await exec
      .update(t.evalCases)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .returning();
    return row;
  }

  async deleteCase(ws: string, id: string, exec: DbExecutor = this.db): Promise<EvalCaseRow | undefined> {
    const [row] = await exec
      .delete(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .returning();
    return row;
  }

  /** Conditional draft -> active. Zero rows (already active / missing) returns undefined: a no-op. */
  async confirmDraft(tx: DbExecutor, ws: string, id: string): Promise<EvalCaseRow | undefined> {
    const [row] = await tx
      .update(t.evalCases)
      .set({ status: 'active', updatedAt: new Date() })
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id), eq(t.evalCases.status, 'draft')))
      .returning();
    return row;
  }

  /** Count of all cases (drafts included) of an owner. */
  async countByOwner(ws: string, owner: OwnerRef, exec: DbExecutor = this.db): Promise<number> {
    const [row] = await exec
      .select({ n: sql<number>`count(*)::int` })
      .from(t.evalCases)
      .where(this.ownerCaseWhere(ws, owner));
    return row?.n ?? 0;
  }

  /** Count of active cases across the workspace. */
  async countActiveCases(ws: string, exec: DbExecutor = this.db): Promise<number> {
    const [row] = await exec
      .select({ n: sql<number>`count(*)::int` })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.status, 'active')));
    return row?.n ?? 0;
  }

  async getBySourceFinding(
    ws: string,
    owner: OwnerRef,
    findingId: string,
    exec: DbExecutor = this.db,
  ): Promise<EvalCaseRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.evalCases)
      .where(and(this.ownerCaseWhere(ws, owner), eq(t.evalCases.sourceFindingId, findingId)));
    return row;
  }

  /**
   * Result rows of the LATEST run (done/partial) that contains each case of the owner. All trials
   * of that run are returned; the caller rolls them up with `caseOutcome`.
   */
  async lastResultPerCase(ws: string, owner: OwnerRef): Promise<LastResultRow[]> {
    const ranked = this.db
      .select({
        caseId: t.evalRunResults.caseId,
        runId: t.evalRunResults.runId,
        runStartedAt: t.evalRuns.startedAt,
        trial: t.evalRunResults.trial,
        outcome: t.evalRunResults.outcome,
        recall: t.evalRunResults.recall,
        precision: t.evalRunResults.precision,
        groundingPassRate: t.evalRunResults.groundingPassRate,
        pass: t.evalRunResults.pass,
        error: t.evalRunResults.error,
        gotFindings: sql<number>`coalesce(jsonb_array_length(case when jsonb_typeof(${t.evalRunResults.findings}) = 'array' then ${t.evalRunResults.findings} end), 0)::int`.as('got_findings'),
        rk: sql<number>`dense_rank() over (partition by ${t.evalRunResults.caseId} order by ${t.evalRuns.startedAt} desc, ${t.evalRuns.id})`.as(
          'rk',
        ),
      })
      .from(t.evalRunResults)
      .innerJoin(t.evalRuns, eq(t.evalRunResults.runId, t.evalRuns.id))
      .where(
        and(
          this.ownerRunWhere(ws, owner),
          inArray(t.evalRuns.status, [...FULL_FINISHED]),
          // Paired skill runs: only the `with` arm describes the owner's last result.
          or(isNull(t.evalRunResults.arm), eq(t.evalRunResults.arm, 'with')),
        ),
      )
      .as('ranked');
    const rows = await this.db
      .select({
        caseId: ranked.caseId,
        runId: ranked.runId,
        runStartedAt: ranked.runStartedAt,
        trial: ranked.trial,
        outcome: ranked.outcome,
        recall: ranked.recall,
        precision: ranked.precision,
        groundingPassRate: ranked.groundingPassRate,
        pass: ranked.pass,
        error: ranked.error,
        gotFindings: ranked.gotFindings,
      })
      .from(ranked)
      .where(eq(ranked.rk, 1))
      .orderBy(asc(ranked.caseId), asc(ranked.trial));
    return rows;
  }

  // ---- snapshot ------------------------------------------------------------

  /**
   * Everything a run freezes, read through ONE `tx` (the service opens it `REPEATABLE READ`):
   * lock + dataset version, active cases (optionally a subset), the agent row + its
   * `agent_versions` row + enabled linked skills with bodies. For a skill owner, `hostAgentId`
   * names the agent that hosts it and the skill row is returned too.
   */
  async snapshotForRun(
    tx: DbExecutor,
    ws: string,
    owner: OwnerRef,
    caseIds?: string[],
    hostAgentId?: string,
  ): Promise<RunSnapshot> {
    const datasetVersion = await this.lockOwner(tx, ws, owner);

    const caseWhere = [this.ownerCaseWhere(ws, owner), eq(t.evalCases.status, 'active')];
    if (caseIds && caseIds.length > 0) caseWhere.push(inArray(t.evalCases.id, caseIds));
    const cases = await tx
      .select()
      .from(t.evalCases)
      .where(and(...caseWhere))
      .orderBy(asc(t.evalCases.name));

    const agentId = owner.kind === 'agent' ? owner.id : hostAgentId;
    let agent: AgentRow | undefined;
    let agentVersion: AgentVersionRow | undefined;
    let linkedSkills: LinkedSkillSnapshot[] = [];
    let hostLinksSkill = false;
    if (agentId) {
      [agent] = await tx
        .select()
        .from(t.agents)
        .where(and(eq(t.agents.workspaceId, ws), eq(t.agents.id, agentId)));
      if (agent) {
        [agentVersion] = await tx
          .select()
          .from(t.agentVersions)
          .where(and(eq(t.agentVersions.agentId, agent.id), eq(t.agentVersions.version, agent.version)));
        const links = await tx
          .select({ skill: t.skills, order: t.agentSkills.order })
          .from(t.agentSkills)
          .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
          .where(and(eq(t.agentSkills.agentId, agent.id), eq(t.skills.enabled, true)))
          .orderBy(asc(t.agentSkills.order), asc(t.agentSkills.skillId));
        linkedSkills = links.map((l) => ({ skill: l.skill, order: l.order }));
      }
    }

    let skill: SkillRow | undefined;
    if (owner.kind === 'skill') {
      [skill] = await tx
        .select()
        .from(t.skills)
        .where(and(eq(t.skills.workspaceId, ws), eq(t.skills.id, owner.id)));
    }

    if (agent && skill) {
      const [link] = await tx
        .select({ skillId: t.agentSkills.skillId })
        .from(t.agentSkills)
        .where(and(eq(t.agentSkills.agentId, agent.id), eq(t.agentSkills.skillId, skill.id)));
      hostLinksSkill = link !== undefined;
    }

    return { datasetVersion, cases, agent, agentVersion, linkedSkills, skill, hostLinksSkill, hostAgentName: agent?.name };
  }

  // ---- runs ----------------------------------------------------------------

  async insertRun(input: EvalRunInsert, exec: DbExecutor = this.db): Promise<EvalRunRow> {
    const [row] = await exec.insert(t.evalRuns).values(input).returning();
    return row!;
  }

  async setStatus(
    ws: string,
    runId: string,
    status: EvalRunRow['status'],
    exec: DbExecutor = this.db,
  ): Promise<void> {
    await exec
      .update(t.evalRuns)
      .set({ status })
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.id, runId)));
  }

  /**
   * Write the final state of a run. Terminal-once: only a `queued`/`running` run is updated, so a
   * late call (zombie execute, deadline) cannot overwrite `failed`/`done`. Returns whether it wrote.
   */
  async finish(
    ws: string,
    runId: string,
    patch: {
      status: EvalRunRow['status'];
      metrics?: unknown;
      costUsd?: number | null;
      durationMs?: number | null;
      error?: string | null;
      pairing?: unknown;
      finishedAt?: Date;
    },
    exec: DbExecutor = this.db,
  ): Promise<boolean> {
    const rows = await exec
      .update(t.evalRuns)
      .set({
        status: patch.status,
        ...(patch.metrics !== undefined ? { metrics: patch.metrics } : {}),
        ...(patch.costUsd !== undefined ? { costUsd: patch.costUsd } : {}),
        ...(patch.durationMs !== undefined ? { durationMs: patch.durationMs } : {}),
        ...(patch.error !== undefined ? { error: patch.error } : {}),
        ...(patch.pairing !== undefined ? { pairing: patch.pairing } : {}),
        finishedAt: patch.finishedAt ?? new Date(),
      })
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          eq(t.evalRuns.id, runId),
          inArray(t.evalRuns.status, [...ACTIVE_STATUSES]),
        ),
      )
      .returning({ id: t.evalRuns.id });
    return rows.length > 0;
  }

  /** Current status of a run (workspace-scoped), or undefined when it does not exist. */
  async getRunStatus(ws: string, runId: string, exec: DbExecutor = this.db): Promise<EvalRunRow['status'] | undefined> {
    const [row] = await exec
      .select({ status: t.evalRuns.status })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.id, runId)));
    return row?.status;
  }

  /** Startup reaper (all workspaces): one bulk update of queued/running runs to `failed`. */
  async failInterrupted(error: string, exec: DbExecutor = this.db): Promise<number> {
    const rows = await exec
      .update(t.evalRuns)
      .set({ status: 'failed', error, finishedAt: new Date() })
      .where(inArray(t.evalRuns.status, [...ACTIVE_STATUSES]))
      .returning({ id: t.evalRuns.id });
    return rows.length;
  }

  /** Full run (frozen cases + config) for the detail view. Workspace-scoped. */
  async getRun(ws: string, runId: string): Promise<EvalRunDetailRow | undefined> {
    const [row] = await this.db
      .select({
        run: t.evalRuns,
        ownerName: ownerNameExpr,
        hostAgent: hostAgentCols,
        costKnownUsd: costKnownExpr(),
        costUnknownExecutions: costUnknownExpr(),
      })
      .from(t.evalRuns)
      .leftJoin(t.agents, eq(t.evalRuns.agentId, t.agents.id))
      .leftJoin(t.skills, eq(t.evalRuns.skillId, t.skills.id))
      .leftJoin(
        hostAgents,
        and(eq(hostAgents.workspaceId, t.evalRuns.workspaceId), sql`${hostAgents.id} = ${hostIdExpr}`),
      )
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.id, runId)));
    return row
      ? {
          ...row.run,
          ownerName: row.ownerName,
          hostAgent: row.hostAgent,
          costKnownUsd: row.costKnownUsd,
          costUnknownExecutions: row.costUnknownExecutions,
        }
      : undefined;
  }

  /** Newest first, bounded. No heavy columns. */
  async listHistory(ws: string, owner: OwnerRef, limit = 50): Promise<EvalRunSummaryRow[]> {
    return this.summarySelect(this.db)
      .where(this.ownerRunWhere(ws, owner))
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(limit);
  }

  /** Full done/partial runs since `since`, oldest first, projected columns only. */
  async listTrend(ws: string, owner: OwnerRef, since: Date): Promise<TrendRow[]> {
    return this.db
      .select({
        id: t.evalRuns.id,
        status: t.evalRuns.status,
        startedAt: t.evalRuns.startedAt,
        datasetVersion: t.evalRuns.datasetVersion,
        promptVersionLabel: t.evalRuns.promptVersionLabel,
        model: t.evalRuns.model,
        metrics: t.evalRuns.metrics,
        trials: t.evalRuns.trials,
        costUsd: t.evalRuns.costUsd,
      })
      .from(t.evalRuns)
      .where(
        and(
          this.ownerRunWhere(ws, owner),
          eq(t.evalRuns.scope, 'full'),
          inArray(t.evalRuns.status, [...FULL_FINISHED]),
          gte(t.evalRuns.startedAt, since),
        ),
      )
      .orderBy(asc(t.evalRuns.startedAt));
  }

  async latestFull(ws: string, owner: OwnerRef): Promise<EvalRunSummaryRow | undefined> {
    const [row] = await this.summarySelect(this.db)
      .where(
        and(
          this.ownerRunWhere(ws, owner),
          eq(t.evalRuns.scope, 'full'),
          inArray(t.evalRuns.status, [...FULL_FINISHED]),
        ),
      )
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(1);
    return row;
  }

  /** Newest full done/partial run of the same dataset version that started before `before`. */
  async previousComparable(
    ws: string,
    owner: OwnerRef,
    datasetVersion: number,
    before: Date,
  ): Promise<EvalRunSummaryRow | undefined> {
    const [row] = await this.summarySelect(this.db)
      .where(
        and(
          this.ownerRunWhere(ws, owner),
          eq(t.evalRuns.scope, 'full'),
          inArray(t.evalRuns.status, [...FULL_FINISHED]),
          eq(t.evalRuns.datasetVersion, datasetVersion),
          lt(t.evalRuns.startedAt, before),
        ),
      )
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(1);
    return row;
  }

  /** Newest full done/partial run (any dataset version) that started before `before`. */
  async previousFull(ws: string, owner: OwnerRef, before: Date): Promise<EvalRunSummaryRow | undefined> {
    const [row] = await this.summarySelect(this.db)
      .where(
        and(
          this.ownerRunWhere(ws, owner),
          eq(t.evalRuns.scope, 'full'),
          inArray(t.evalRuns.status, [...FULL_FINISHED]),
          lt(t.evalRuns.startedAt, before),
        ),
      )
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(1);
    return row;
  }

  /** Queued/running runs of the workspace (polling). */
  async listActive(ws: string): Promise<EvalRunSummaryRow[]> {
    return this.summarySelect(this.db)
      .where(and(eq(t.evalRuns.workspaceId, ws), inArray(t.evalRuns.status, [...ACTIVE_STATUSES])))
      .orderBy(desc(t.evalRuns.startedAt));
  }

  /** The owner's queued/running run, if any (inside a tx when given). */
  async activeRunFor(ws: string, owner: OwnerRef, exec: DbExecutor = this.db): Promise<EvalRunSummaryRow | undefined> {
    const [row] = await this.summarySelect(exec)
      .where(and(this.ownerRunWhere(ws, owner), inArray(t.evalRuns.status, [...ACTIVE_STATUSES])))
      .limit(1);
    return row;
  }

  /** Dashboard recents: AGENT runs only, newest first. */
  async recentAgentRuns(ws: string, limit = 20): Promise<EvalRunSummaryRow[]> {
    return this.summarySelect(this.db)
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.ownerKind, 'agent')))
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(limit);
  }

  /** Per agent: active case count + its last 10 full done/partial runs (newest first). */
  async dashboardAgentRows(ws: string): Promise<DashboardAgentRows[]> {
    const agents = await this.db
      .select({ id: t.agents.id, name: t.agents.name, model: t.agents.model, enabled: t.agents.enabled })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, ws))
      .orderBy(asc(t.agents.name));

    const counts = await this.db
      .select({ ownerId: t.evalCases.ownerId, n: sql<number>`count(*)::int` })
      .from(t.evalCases)
      .where(
        and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.ownerKind, 'agent'), eq(t.evalCases.status, 'active')),
      )
      .groupBy(t.evalCases.ownerId);
    const countBy = new Map(counts.map((c) => [c.ownerId, c.n]));

    const ranked = this.db
      .select({
        ...summaryCols,
        ownerName: t.agents.name,
        rk: sql<number>`row_number() over (partition by ${t.evalRuns.ownerId} order by ${t.evalRuns.startedAt} desc)`.as(
          'rk',
        ),
      })
      .from(t.evalRuns)
      .innerJoin(t.agents, eq(t.evalRuns.agentId, t.agents.id))
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          eq(t.evalRuns.ownerKind, 'agent'),
          eq(t.evalRuns.scope, 'full'),
          inArray(t.evalRuns.status, [...FULL_FINISHED]),
        ),
      )
      .as('ranked');
    const runs = await this.db.select().from(ranked).where(lte(ranked.rk, 10)).orderBy(desc(ranked.startedAt));

    const runsBy = new Map<string, EvalRunSummaryRow[]>();
    for (const { rk: _rk, ...rest } of runs) {
      const run: EvalRunSummaryRow = { ...rest, hostAgent: { id: null, name: null } };
      const list = runsBy.get(run.ownerId) ?? [];
      list.push(run);
      runsBy.set(run.ownerId, list);
    }
    return agents.map((agent) => ({
      agent,
      casesActive: countBy.get(agent.id) ?? 0,
      runs: runsBy.get(agent.id) ?? [],
    }));
  }

  // ---- results (only through a workspace-scoped run) ------------------------

  async insertResults(rows: EvalRunResultInsert[], exec: DbExecutor = this.db): Promise<void> {
    if (rows.length === 0) return;
    await exec.insert(t.evalRunResults).values(rows);
  }

  /** Results of a run, ordered by case name then trial. Joins the workspace-scoped run: a foreign run id yields []. */
  async listByRun(ws: string, runId: string): Promise<EvalRunResultRow[]> {
    const rows = await this.db
      .select({ result: t.evalRunResults })
      .from(t.evalRunResults)
      .innerJoin(t.evalRuns, eq(t.evalRunResults.runId, t.evalRuns.id))
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.id, runId)))
      .orderBy(asc(t.evalRunResults.caseName), asc(t.evalRunResults.trial));
    return rows.map((r) => r.result);
  }

  // ---- estimate history ------------------------------------------------------

  /**
   * ONE query for the estimate math: finished (done/partial, any scope) runs of `models` with a
   * non-null cost. A row is kept when it is among the newest 10 of its (owner, model) for the
   * given `owners`, or among the newest 20 of its model in the workspace. Ranks are returned so
   * the pure layer picks the tier. No heavy jsonb columns.
   */
  async estimateHistoryBulk(
    ws: string,
    models: string[],
    owners: OwnerRef[],
    ownerLimit = 10,
    modelLimit = 20,
  ): Promise<EstimateHistoryRow[]> {
    if (models.length === 0) return [];
    const ownerIds = owners.map((o) => o.id);
    const ranked = this.db
      .select({
        runId: t.evalRuns.id,
        ownerKind: t.evalRuns.ownerKind,
        ownerId: t.evalRuns.ownerId,
        model: t.evalRuns.model,
        scope: t.evalRuns.scope,
        trials: t.evalRuns.trials,
        arms: t.evalRuns.arms,
        costUsd: t.evalRuns.costUsd,
        durationMs: t.evalRuns.durationMs,
        metrics: t.evalRuns.metrics,
        startedAt: t.evalRuns.startedAt,
        ownerRank: sql<number>`row_number() over (partition by ${t.evalRuns.ownerKind}, ${t.evalRuns.ownerId}, ${t.evalRuns.model} order by ${t.evalRuns.startedAt} desc, ${t.evalRuns.id})`
          .mapWith(Number)
          .as('owner_rank'),
        modelRank: sql<number>`row_number() over (partition by ${t.evalRuns.model} order by ${t.evalRuns.startedAt} desc, ${t.evalRuns.id})`
          .mapWith(Number)
          .as('model_rank'),
      })
      .from(t.evalRuns)
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          inArray(t.evalRuns.model, models),
          inArray(t.evalRuns.status, [...FULL_FINISHED]),
          sql`${t.evalRuns.costUsd} is not null`,
        ),
      )
      .as('ranked');
    const ownerPart =
      ownerIds.length > 0
        ? and(lte(ranked.ownerRank, ownerLimit), inArray(ranked.ownerId, ownerIds))
        : undefined;
    return this.db
      .select()
      .from(ranked)
      .where(or(lte(ranked.modelRank, modelLimit), ownerPart))
      .orderBy(desc(ranked.startedAt));
  }

  // ---- run all ---------------------------------------------------------------

  /**
   * Raw candidates for "Run all evals": every agent (with provider/model + active case count)
   * and every skill (+ enabled flag, active case count, linked agents by name, host id of its
   * latest run). Filtering (enabled, key, active run) is the service's job. Ordered by name.
   */
  async runAllCandidates(ws: string): Promise<RunAllCandidate[]> {
    const agents = await this.db
      .select({
        id: t.agents.id,
        name: t.agents.name,
        enabled: t.agents.enabled,
        provider: t.agents.provider,
        model: t.agents.model,
      })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, ws))
      .orderBy(asc(t.agents.name), asc(t.agents.id));
    const skills = await this.db
      .select({ id: t.skills.id, name: t.skills.name, enabled: t.skills.enabled })
      .from(t.skills)
      .where(eq(t.skills.workspaceId, ws))
      .orderBy(asc(t.skills.name), asc(t.skills.id));

    const counts = await this.db
      .select({
        ownerKind: t.evalCases.ownerKind,
        ownerId: t.evalCases.ownerId,
        n: sql<number>`count(*)::int`,
      })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.status, 'active')))
      .groupBy(t.evalCases.ownerKind, t.evalCases.ownerId);
    const countBy = new Map(counts.map((c) => [`${c.ownerKind}:${c.ownerId}`, c.n]));

    const links = await this.db
      .select({
        skillId: t.agentSkills.skillId,
        id: t.agents.id,
        name: t.agents.name,
        provider: t.agents.provider,
      })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agentSkills.agentId, t.agents.id))
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .where(and(eq(t.agents.workspaceId, ws), eq(t.skills.workspaceId, ws)))
      .orderBy(asc(t.agents.name), asc(t.agents.id));
    const linksBy = new Map<string, RunAllLinkedAgent[]>();
    for (const l of links) {
      const list = linksBy.get(l.skillId) ?? [];
      list.push({ id: l.id, name: l.name, provider: l.provider });
      linksBy.set(l.skillId, list);
    }

    const latestHosts = await this.db
      .selectDistinctOn([t.evalRuns.ownerId], {
        ownerId: t.evalRuns.ownerId,
        hostId: sql<string | null>`coalesce(${t.evalRuns.hostAgentId}, (${t.evalRuns.config}->>'agent_id')::uuid)`,
      })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.ownerKind, 'skill')))
      .orderBy(asc(t.evalRuns.ownerId), desc(t.evalRuns.startedAt), asc(t.evalRuns.id));
    const hostBy = new Map(latestHosts.map((h) => [h.ownerId, h.hostId]));

    return [
      ...agents.map(
        (a): RunAllCandidate => ({
          kind: 'agent',
          id: a.id,
          name: a.name,
          enabled: a.enabled,
          provider: a.provider,
          model: a.model,
          casesActive: countBy.get(`agent:${a.id}`) ?? 0,
          linkedAgents: [],
          latestRunHostId: null,
        }),
      ),
      ...skills.map(
        (k): RunAllCandidate => ({
          kind: 'skill',
          id: k.id,
          name: k.name,
          enabled: k.enabled,
          provider: null,
          model: null,
          casesActive: countBy.get(`skill:${k.id}`) ?? 0,
          linkedAgents: linksBy.get(k.id) ?? [],
          latestRunHostId: hostBy.get(k.id) ?? null,
        }),
      ),
    ];
  }

  // ---- batches ---------------------------------------------------------------

  /** Insert a batch row. A unique violation means another batch is active (service maps it to 409). */
  async insertBatch(tx: DbExecutor, input: EvalBatchInsert): Promise<EvalBatchRow> {
    const [row] = await tx.insert(t.evalBatches).values(input).returning();
    return row!;
  }

  async activeBatch(ws: string, exec: DbExecutor = this.db): Promise<EvalBatchRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.evalBatches)
      .where(and(eq(t.evalBatches.workspaceId, ws), eq(t.evalBatches.status, 'active')))
      .limit(1);
    return row;
  }

  /** Newest batch of the workspace (any status). */
  async latestBatch(ws: string, exec: DbExecutor = this.db): Promise<EvalBatchRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.evalBatches)
      .where(eq(t.evalBatches.workspaceId, ws))
      .orderBy(desc(t.evalBatches.createdAt), desc(t.evalBatches.id))
      .limit(1);
    return row;
  }

  async getBatch(ws: string, id: string, exec: DbExecutor = this.db): Promise<EvalBatchRow | undefined> {
    const [row] = await exec
      .select()
      .from(t.evalBatches)
      .where(and(eq(t.evalBatches.workspaceId, ws), eq(t.evalBatches.id, id)));
    return row;
  }

  async insertBatchItems(tx: DbExecutor, rows: EvalBatchItemInsert[]): Promise<void> {
    if (rows.length === 0) return;
    await tx.insert(t.evalBatchItems).values(rows);
  }

  /** Items of a batch ordered by position; scoped through the workspace-scoped batch. */
  async batchItems(ws: string, batchId: string, exec: DbExecutor = this.db): Promise<EvalBatchItemRow[]> {
    const rows = await exec
      .select({ item: t.evalBatchItems })
      .from(t.evalBatchItems)
      .innerJoin(t.evalBatches, eq(t.evalBatchItems.batchId, t.evalBatches.id))
      .where(and(eq(t.evalBatches.workspaceId, ws), eq(t.evalBatches.id, batchId)))
      .orderBy(asc(t.evalBatchItems.position));
    return rows.map((r) => r.item);
  }

  /** Run summaries that belong to a batch, oldest first. */
  async batchRuns(ws: string, batchId: string, exec: DbExecutor = this.db): Promise<EvalRunSummaryRow[]> {
    return this.summarySelect(exec)
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.batchId, batchId)))
      .orderBy(asc(t.evalRuns.startedAt), asc(t.evalRuns.id));
  }

  /**
   * Set a batch status (stamps `finished_at` unless the new status is `active`). With
   * `onlyIfActive` the update is a no-op on a batch that already ended. Returns whether it wrote.
   */
  async setBatchStatus(
    ws: string,
    id: string,
    status: EvalBatchRow['status'],
    onlyIfActive = false,
    exec: DbExecutor = this.db,
  ): Promise<boolean> {
    const rows = await exec
      .update(t.evalBatches)
      .set({ status, finishedAt: status === 'active' ? null : new Date() })
      .where(
        and(
          eq(t.evalBatches.workspaceId, ws),
          eq(t.evalBatches.id, id),
          ...(onlyIfActive ? [eq(t.evalBatches.status, 'active')] : []),
        ),
      )
      .returning({ id: t.evalBatches.id });
    return rows.length > 0;
  }

  /** Startup reaper (all workspaces): every active batch becomes `interrupted`. */
  async interruptActiveBatches(exec: DbExecutor = this.db): Promise<number> {
    const rows = await exec
      .update(t.evalBatches)
      .set({ status: 'interrupted', finishedAt: new Date() })
      .where(eq(t.evalBatches.status, 'active'))
      .returning({ id: t.evalBatches.id });
    return rows.length;
  }

  // ---- dashboard: skills -------------------------------------------------------

  /** Skills with at least one active case, with their latest finished run and latest full paired run. */
  async dashboardSkillRows(ws: string): Promise<DashboardSkillRows[]> {
    const skills = await this.db
      .select({ id: t.skills.id, name: t.skills.name, enabled: t.skills.enabled })
      .from(t.skills)
      .where(eq(t.skills.workspaceId, ws))
      .orderBy(asc(t.skills.name), asc(t.skills.id));

    const counts = await this.db
      .select({ ownerId: t.evalCases.ownerId, n: sql<number>`count(*)::int` })
      .from(t.evalCases)
      .where(
        and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.ownerKind, 'skill'), eq(t.evalCases.status, 'active')),
      )
      .groupBy(t.evalCases.ownerId);
    const countBy = new Map(counts.map((c) => [c.ownerId, c.n]));

    const latestPerSkill = async (extra: ReturnType<typeof eq>[]) => {
      const rows = await this.db
        .selectDistinctOn([t.evalRuns.ownerId], { ...summaryCols, ownerName: ownerNameExpr, hostAgent: hostAgentCols })
        .from(t.evalRuns)
        .leftJoin(t.agents, eq(t.evalRuns.agentId, t.agents.id))
        .leftJoin(t.skills, eq(t.evalRuns.skillId, t.skills.id))
        .leftJoin(
          hostAgents,
          and(eq(hostAgents.workspaceId, t.evalRuns.workspaceId), sql`${hostAgents.id} = ${hostIdExpr}`),
        )
        .where(
          and(
            eq(t.evalRuns.workspaceId, ws),
            eq(t.evalRuns.ownerKind, 'skill'),
            inArray(t.evalRuns.status, [...FULL_FINISHED]),
            ...extra,
          ),
        )
        .orderBy(asc(t.evalRuns.ownerId), desc(t.evalRuns.startedAt), asc(t.evalRuns.id));
      return new Map<string, EvalRunSummaryRow>(rows.map((r) => [r.ownerId, r]));
    };
    const lastRuns = await latestPerSkill([]);
    const lastFulls = await latestPerSkill([eq(t.evalRuns.scope, 'full'), eq(t.evalRuns.arms, 2)]);

    return skills
      .filter((k) => (countBy.get(k.id) ?? 0) >= 1)
      .map((skill) => ({
        skill,
        casesActive: countBy.get(skill.id) ?? 0,
        lastRun: lastRuns.get(skill.id),
        lastFull: lastFulls.get(skill.id),
      }));
  }
}
