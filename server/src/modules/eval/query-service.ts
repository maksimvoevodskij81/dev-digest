/**
 * Eval read side + Promote (application layer). Everything is scoped by workspace; a run id that is
 * not in the workspace is a 404. Promote reuses the agents / skills services, so versioning rules
 * (new version only on a real change, `agent_versions` snapshot, skill history) stay in one place.
 */
import type {
  Agent,
  Skill,
} from '@devdigest/shared';
import type {
  EvalCallout,
  EvalCompareView,
  EvalFrozenConfig,
  EvalOwnerOverview,
  EvalPromoteResult,
  EvalRunDetail,
  EvalRunSummary,
  EvalWorkspaceDashboard,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import type { EvalOwnerKind } from '@devdigest/shared/contracts/knowledge.js';
import type { Container } from '../../platform/container.js';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { AgentsService } from '../agents/service.js';
import { SkillsService } from '../skills/service.js';
import {
  buildCompare,
  buildOverview,
  buildTrend,
  configEqualsCurrent,
  toExecutionResults,
  toRunDetail,
  toRunSummary,
  type CurrentConfig,
} from './helpers.js';
import { buildCallout, pickCalloutRuns } from './callout.js';
import { EvalRepository, type OwnerRef } from './repository.js';

export const ALREADY_CURRENT = 'Already current';
const DAY_MS = 86_400_000;

/** The slice of the agents service this service needs (fakeable in tests). */
export interface AgentsPort {
  get(ws: string, id: string): Promise<Agent | undefined>;
  update(
    ws: string,
    id: string,
    patch: { provider: Agent['provider']; model: string; system_prompt: string; strategy: Agent['strategy'] },
  ): Promise<Agent | undefined>;
}

/** The slice of the skills service this service needs. */
export interface SkillsPort {
  get(ws: string, id: string): Promise<Skill>;
  restore(ws: string, id: string, version: number): Promise<Skill>;
}

/** The slice of the repository this service needs. */
export type EvalQueryRepo = Pick<
  EvalRepository,
  | 'getRun'
  | 'listByRun'
  | 'listHistory'
  | 'listTrend'
  | 'latestFull'
  | 'previousComparable'
  | 'previousFull'
  | 'dashboardSkillRows'
  | 'listActive'
  | 'activeRunFor'
  | 'recentAgentRuns'
  | 'dashboardAgentRows'
  | 'countActiveCases'
  | 'countByOwner'
  | 'listCases'
  | 'ownerName'
>;

export interface EvalQueryDeps {
  repo?: EvalQueryRepo;
  agents?: AgentsPort;
  skills?: SkillsPort;
  /** Current dataset version of an owner (0 when it has no case yet). */
  datasetVersion?: (ws: string, owner: OwnerRef) => Promise<number>;
  now?: () => Date;
}

export class EvalQueryService {
  private repo: EvalQueryRepo;
  private agents: AgentsPort;
  private skills: SkillsPort;
  private readDatasetVersion: (ws: string, owner: OwnerRef) => Promise<number>;
  private now: () => Date;

  constructor(container: Container, deps: EvalQueryDeps = {}) {
    const repo = deps.repo ?? new EvalRepository(container.db);
    this.repo = repo;
    this.agents = deps.agents ?? (new AgentsService(container) as AgentsPort);
    this.skills = deps.skills ?? (new SkillsService(container) as SkillsPort);
    this.now = deps.now ?? (() => new Date());
    this.readDatasetVersion =
      deps.datasetVersion ?? ((ws, owner) => (repo as EvalRepository).getDatasetVersion(ws, owner));
  }

  /** One run with its frozen config and results (AC-43). */
  async getRun(ws: string, runId: string): Promise<EvalRunDetail> {
    const row = await this.repo.getRun(ws, runId);
    if (!row) throw new NotFoundError('Eval run not found');
    const results = await this.repo.listByRun(ws, runId);
    return toRunDetail(row, results);
  }

  /** Two runs of the same owner, older -> newer (AC-45, AC-46). */
  async compare(ws: string, baseId: string, headId: string): Promise<EvalCompareView> {
    const [a, b] = await Promise.all([this.repo.getRun(ws, baseId), this.repo.getRun(ws, headId)]);
    if (!a || !b) throw new NotFoundError('Eval run not found');
    if (a.ownerKind !== b.ownerKind || a.ownerId !== b.ownerId) {
      throw new ValidationError('Runs belong to different owners and cannot be compared');
    }
    const [ra, rb] = await Promise.all([this.repo.listByRun(ws, a.id), this.repo.listByRun(ws, b.id)]);
    const compare = buildCompare(
      { summary: toRunSummary(a), config: a.config as EvalFrozenConfig, results: toExecutionResults(ra) },
      { summary: toRunSummary(b), config: b.config as EvalFrozenConfig, results: toExecutionResults(rb) },
    );
    const current = await this.currentConfig(ws, a.ownerKind, a.ownerId);
    const isCurrent = (cfg: EvalFrozenConfig): boolean => !!current && configEqualsCurrent(cfg, current);
    // `compare.base` / `compare.head` are ordered by time; map the flags to the same order.
    const baseRow = compare.base.id === a.id ? a : b;
    const headRow = compare.head.id === a.id ? a : b;
    return {
      ...compare,
      is_current: {
        base: isCurrent(baseRow.config as EvalFrozenConfig),
        head: isCurrent(headRow.config as EvalFrozenConfig),
      },
    };
  }

  /** Owner dashboard (AC-49, AC-52). `days` 0 or undefined = all time. Separate bounded queries. */
  async overview(ws: string, owner: OwnerRef, days?: number): Promise<EvalOwnerOverview> {
    const name = await this.repo.ownerName(ws, owner);
    if (name === undefined) throw new NotFoundError('Owner not found');
    const since = days && days > 0 ? new Date(this.now().getTime() - days * DAY_MS) : new Date(0);

    const [cases, datasetVersion, latestRow, trendRows, historyRows, activeRow] = await Promise.all([
      this.repo.listCases(ws, owner),
      this.readDatasetVersion(ws, owner),
      this.repo.latestFull(ws, owner),
      this.repo.listTrend(ws, owner, since),
      this.repo.listHistory(ws, owner, 50),
      this.repo.activeRunFor(ws, owner),
    ]);
    const [previousRow, previousFullRow] = latestRow
      ? await Promise.all([
          this.repo.previousComparable(ws, owner, latestRow.datasetVersion, latestRow.startedAt),
          owner.kind === 'agent' ? this.repo.previousFull(ws, owner, latestRow.startedAt) : undefined,
        ])
      : [undefined, undefined];
    const latestSummary = latestRow ? toRunSummary(latestRow) : null;
    const previousSummary = previousRow ? toRunSummary(previousRow) : null;
    const callout =
      owner.kind === 'agent'
        ? await this.loadCallout(ws, {
            latestFull: latestSummary,
            previousComparable: previousSummary,
            previousFull: previousFullRow ? toRunSummary(previousFullRow) : null,
            active: activeRow ? toRunSummary(activeRow) : null,
          })
        : null;

    const overview = buildOverview({
      owner: { kind: owner.kind, id: owner.id, name },
      casesTotal: cases.length,
      casesActive: cases.filter((c) => c.status === 'active').length,
      datasetVersion,
      latestFull: latestSummary,
      previousComparable: previousSummary,
      trend: buildTrend(trendRows),
      history: historyRows.map(toRunSummary),
      active: activeRow ? toRunSummary(activeRow) : null,
    });
    return { ...overview, callout };
  }

  /** Agent callout (P-2..P-10): the two runs are picked purely, then their configs and results are loaded. */
  private async loadCallout(ws: string, input: Parameters<typeof pickCalloutRuns>[0]): Promise<EvalCallout | null> {
    const { head, base, previousFull } = pickCalloutRuns(input);
    if (!head || (!base && !previousFull)) return null;
    const [headRow, baseRow, headRes, baseRes] = await Promise.all([
      this.repo.getRun(ws, head.id),
      base ? this.repo.getRun(ws, base.id) : undefined,
      base ? this.repo.listByRun(ws, head.id) : [],
      base ? this.repo.listByRun(ws, base.id) : [],
    ]);
    return buildCallout({
      head,
      base,
      previousFull,
      headConfig: (headRow?.config as EvalFrozenConfig | undefined) ?? null,
      baseConfig: (baseRow?.config as EvalFrozenConfig | undefined) ?? null,
      headResults: toExecutionResults(headRes),
      baseResults: toExecutionResults(baseRes),
    });
  }

  /** Workspace dashboard (AC-55, AC-56): every agent, plus the 20 newest AGENT runs. */
  async dashboard(ws: string): Promise<EvalWorkspaceDashboard> {
    const [rows, recent, casesTotal, skillRows] = await Promise.all([
      this.repo.dashboardAgentRows(ws),
      this.repo.recentAgentRuns(ws, 20),
      this.repo.countActiveCases(ws),
      this.repo.dashboardSkillRows(ws),
    ]);
    return {
      cases_total: casesTotal,
      agents: rows.map(({ agent, casesActive, runs }) => {
        const summaries = runs.map(toRunSummary); // newest first
        return {
          agent_id: agent.id,
          name: agent.name,
          model: agent.model,
          enabled: agent.enabled,
          cases_active: casesActive,
          last_full: summaries[0] ?? null,
          recall_trend: [...summaries].reverse().map((r) => r.metrics.recall),
        };
      }),
      recent_runs: recent.map(toRunSummary),
      skills: skillRows.map(({ skill, casesActive, lastRun, lastFull }) => {
        const last = lastRun ? toRunSummary(lastRun) : null;
        const full = lastFull ? toRunSummary(lastFull) : null;
        return {
          skill_id: skill.id,
          name: skill.name,
          cases_active: casesActive,
          host_agent_name: last?.host_agent?.name ?? full?.host_agent?.name ?? null,
          last_run: last,
          last_full: full,
        };
      }),
    };
  }

  /** Queued + running runs of the workspace (polling, AC-30). */
  async listActive(ws: string): Promise<EvalRunSummary[]> {
    return (await this.repo.listActive(ws)).map(toRunSummary);
  }

  /**
   * Promote (AC-47, AC-48, AC-61): the run's frozen config becomes the owner's current one as a NEW
   * version. Equal to the current config -> 422 "Already current", nothing is written. Skill links
   * and skill bodies are never touched by an agent promote.
   */
  async promote(ws: string, runId: string): Promise<EvalPromoteResult> {
    const run = await this.repo.getRun(ws, runId);
    if (!run) throw new NotFoundError('Eval run not found');
    const frozen = run.config as EvalFrozenConfig;
    const current = await this.currentConfig(ws, run.ownerKind, run.ownerId);
    if (!current) throw new NotFoundError('Owner not found');
    if (configEqualsCurrent(frozen, current)) throw new ValidationError(ALREADY_CURRENT);

    if (current.kind === 'skill') {
      const version = frozen.skill_under_test?.version;
      if (version === undefined) throw new ValidationError('Run has no frozen skill version');
      const skill = await this.skills.restore(ws, run.ownerId, version);
      return { owner_kind: 'skill', owner_id: run.ownerId, new_version: skill.version };
    }
    const agent = await this.agents.update(ws, run.ownerId, {
      provider: frozen.provider,
      model: frozen.model,
      system_prompt: frozen.system_prompt,
      strategy: frozen.strategy,
    });
    if (!agent) throw new NotFoundError('Agent not found');
    return { owner_kind: 'agent', owner_id: run.ownerId, new_version: agent.version };
  }

  /** The owner's live config in the shape `configEqualsCurrent` expects; undefined when it is gone. */
  private async currentConfig(ws: string, kind: EvalOwnerKind, id: string): Promise<CurrentConfig | undefined> {
    if (kind === 'agent') {
      const a = await this.agents.get(ws, id);
      return a
        ? { kind: 'agent', provider: a.provider, model: a.model, system_prompt: a.system_prompt, strategy: a.strategy }
        : undefined;
    }
    try {
      const s = await this.skills.get(ws, id);
      return { kind: 'skill', skill_id: s.id, version: s.version };
    } catch (err) {
      if (err instanceof NotFoundError) return undefined;
      throw err;
    }
  }
}
