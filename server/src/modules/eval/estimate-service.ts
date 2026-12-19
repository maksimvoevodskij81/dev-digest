import type { LLMProvider, Provider } from '@devdigest/shared';
import type {
  EvalEstimateQuery,
  EvalRunAllPlan,
  EvalRunAllPlanRow,
  EvalRunEstimate,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import type { Container } from '../../platform/container.js';
import { routeOf, routeOfError, type LlmContext, type LlmRoute } from '../../platform/llm-routing.js';
import { ConfigError, NotFoundError, ValidationError } from '../../platform/errors.js';
import {
  EvalRepository,
  type EstimateHistoryRow,
  type OwnerRef,
  type RunAllCandidate,
} from './repository.js';
import { ESTIMATE_OWNER_RUNS, ESTIMATE_WORKSPACE_RUNS } from './constants.js';
import { evalLlmContext } from './helpers.js';
import { buildEstimate, buildRunAllPlan, resolveSkillHost, type HistoryRun } from './estimate.js';

type EstimateRepo = Pick<
  EvalRepository,
  'runAllCandidates' | 'listCases' | 'listActive' | 'activeRunFor' | 'activeBatch' | 'estimateHistoryBulk'
> &
  Partial<Pick<EvalRepository, 'caseSourceRepos'>>;

export interface EvalEstimateServiceDeps {
  repo?: EstimateRepo;
  /** Resolves the provider adapter; a `ConfigError` means "no API key". Never used to call a model. */
  llm?: (provider: Provider, ctx: LlmContext) => Promise<LLMProvider>;
}

/** What the run services need from an estimate (SA-2): per-execution totals for the scope. */
export interface ScopeEstimate {
  executions: number;
  cost_usd: number | null;
  duration_ms: number | null;
}

interface Probe {
  hasKey: boolean;
  route: LlmRoute | undefined;
}

type Host = { id: string; name: string; provider: Provider; model: string };

/** Only a work or enforced route changes what runs; owners empty -> the configured host is priced. */
const effectiveRoute = (r: LlmRoute | undefined): LlmRoute | undefined =>
  r && (r.profile === 'work' || r.enforced) ? r : undefined;
const ownerKey = (kind: string, id: string): string => `${kind}:${id}`;

function casesTotalOf(metrics: unknown): number {
  const n = (metrics as { cases_total?: unknown } | null)?.cases_total;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

function toHistoryRun(row: EstimateHistoryRow): HistoryRun | null {
  if (row.model === null) return null;
  return {
    owner_id: row.ownerId,
    model: row.model,
    cost_usd: row.costUsd,
    duration_ms: row.durationMs,
    cases_total: casesTotalOf(row.metrics),
    trials: row.trials,
    arms: row.arms,
    started_at: row.startedAt.toISOString(),
  };
}

/**
 * Application service: eval estimates and the Run all plan. Read-only - it never writes and never
 * calls a model (key presence is checked by resolving the adapter only).
 */
export class EvalEstimateService {
  private repo: EstimateRepo;
  private llmFor: NonNullable<EvalEstimateServiceDeps['llm']>;

  constructor(container: Container, deps: EvalEstimateServiceDeps = {}) {
    this.repo = deps.repo ?? new EvalRepository(container.db);
    this.llmFor = deps.llm ?? ((p, ctx) => container.llm(p, ctx));
  }

  async estimate(ws: string, owner: OwnerRef, query: EvalEstimateQuery = {}): Promise<EvalRunEstimate> {
    const candidates = await this.repo.runAllCandidates(ws);
    const cand = candidates.find((c) => c.kind === owner.kind && c.id === owner.id);
    if (!cand) throw new NotFoundError(owner.kind === 'agent' ? 'Agent not found' : 'Skill not found');

    const caseCount = await this.countCases(ws, owner, cand, query.case_ids);
    const host = this.hostFor(cand, candidates, query.host_agent_id);
    const keyAgent = owner.kind === 'agent' ? this.agentHost(cand) : host;
    const repos = (await this.repo.caseSourceRepos?.(ws, owner, query.case_ids)) ?? [];
    const probed = keyAgent ? await this.probe(ws, keyAgent, repos) : null;
    const eff = keyAgent ? this.effective(keyAgent, probed?.route) : null;
    const missingApiKey = probed ? !probed.hasKey : false;
    const active = await this.repo.activeRunFor(ws, owner);
    const history = eff ? await this.loadHistory(ws, [eff.model], [owner]) : [];

    return buildEstimate({
      ownerKind: owner.kind,
      ownerId: owner.id,
      hostAgentId: owner.kind === 'skill' ? (host?.id ?? null) : null,
      provider: eff?.provider ?? null,
      model: eff?.model ?? null,
      cases: caseCount,
      trials: query.trials ?? 1,
      missingApiKey,
      activeRunId: active?.id ?? null,
      skillDisabled: owner.kind === 'skill' && !cand.enabled,
      history,
    });
  }

  /** Injected into the run services (SA-2): the quote for a start with this scope. */
  forScope = async (
    ws: string,
    owner: OwnerRef,
    scope: EvalEstimateQuery = {},
  ): Promise<ScopeEstimate> => {
    const e = await this.estimate(ws, owner, scope);
    return { executions: e.executions, cost_usd: e.cost_usd, duration_ms: e.duration_ms };
  };

  /** Run all plan: ONE history query for the whole plan, ONE key check per provider. */
  async planRunAll(ws: string): Promise<EvalRunAllPlan> {
    const candidates = await this.repo.runAllCandidates(ws);
    const batch = await this.repo.activeBatch(ws);
    const activeRuns = await this.repo.listActive(ws);
    const activeBy = new Map(activeRuns.map((r) => [ownerKey(r.ownerKind, r.ownerId), r.id]));

    const listed = candidates.filter((c) => c.kind === 'skill' || c.enabled);
    const resolved = listed.map((cand) => ({
      cand,
      host: cand.kind === 'agent' ? this.agentHost(cand) : this.hostFor(cand, candidates),
    }));

    // Work context per owner: source repos of its active cases ([] = personal, nothing changes).
    const reposBy = new Map<string, string[]>();
    for (const { cand } of resolved) {
      const repos = (await this.repo.caseSourceRepos?.(ws, { kind: cand.kind, id: cand.id })) ?? [];
      reposBy.set(ownerKey(cand.kind, cand.id), repos);
    }

    // ONE key check per provider + profile (work context changes which key is needed).
    const keyCache = new Map<string, Promise<Probe>>();
    const probeFor = (host: Host, repos: string[]): Promise<Probe> => {
      const k = `${host.provider}|${host.model}|${repos.join(",")}`;
      let hit = keyCache.get(k);
      if (!hit) {
        hit = this.probe(ws, host, repos);
        keyCache.set(k, hit);
      }
      return hit;
    };

    const probes = new Map<string, Probe>();
    for (const { cand, host } of resolved) {
      if (host) probes.set(ownerKey(cand.kind, cand.id), await probeFor(host, reposBy.get(ownerKey(cand.kind, cand.id)) ?? []));
    }
    const effOf = (cand: RunAllCandidate, host: Host | null): Host | null =>
      host ? this.effective(host, probes.get(ownerKey(cand.kind, cand.id))?.route) : null;

    const models = [...new Set(resolved.flatMap((r) => { const h = effOf(r.cand, r.host); return h ? [h.model] : []; }))];
    const owners: OwnerRef[] = resolved.map((r) => ({ kind: r.cand.kind, id: r.cand.id }));
    const history = await this.loadHistory(ws, models, owners);

    const rows: EvalRunAllPlanRow[] = [];
    for (const { cand, host: rawHost } of resolved) {
      const host = effOf(cand, rawHost);
      const missingApiKey = rawHost ? !(probes.get(ownerKey(cand.kind, cand.id))?.hasKey ?? true) : false;
      const activeRunId = activeBy.get(ownerKey(cand.kind, cand.id)) ?? null;
      const estimate = buildEstimate({
        ownerKind: cand.kind,
        ownerId: cand.id,
        hostAgentId: cand.kind === 'skill' ? (host?.id ?? null) : null,
        provider: host?.provider ?? null,
        model: host?.model ?? null,
        cases: cand.casesActive,
        trials: 1,
        missingApiKey,
        activeRunId,
        skillDisabled: cand.kind === 'skill' && !cand.enabled,
        history,
      });
      rows.push({
        owner_kind: cand.kind,
        owner_id: cand.id,
        owner_name: cand.name,
        host_agent: cand.kind === 'skill' && host ? { id: host.id, name: host.name } : null,
        action: estimate.blocking ? 'skip' : 'start',
        reason: estimate.blocking?.reason ?? null,
        active_run_id: estimate.blocking?.active_run_id ?? null,
        estimate,
      });
    }
    return buildRunAllPlan(rows, batch?.id ?? null);
  }

  // ---- helpers -------------------------------------------------------------

  /** An agent candidate as its own host (null when it has no model). */
  private agentHost(cand: RunAllCandidate): Host | null {
    if (cand.provider === null || cand.model === null) return null;
    return { id: cand.id, name: cand.name, provider: cand.provider, model: cand.model };
  }

  /**
   * Skill host: the requested one when it is a linked agent, else the P-20 pick. Agent owners have
   * no host. An unlinked requested host gives null (blocking `no_host_agent`).
   */
  private hostFor(
    cand: RunAllCandidate,
    candidates: readonly RunAllCandidate[],
    requestedId?: string,
  ): Host | null {
    if (cand.kind === 'agent') return null;
    const linked = requestedId
      ? cand.linkedAgents.filter((a) => a.id === requestedId)
      : cand.linkedAgents;
    const pick = resolveSkillHost(requestedId ? null : cand.latestRunHostId, linked);
    if (!pick) return null;
    const agent = candidates.find((c) => c.kind === 'agent' && c.id === pick.id);
    return agent ? this.agentHost(agent) : null;
  }

  private async countCases(
    ws: string,
    owner: OwnerRef,
    cand: RunAllCandidate,
    caseIds: string[] | undefined,
  ): Promise<number> {
    if (!caseIds || caseIds.length === 0) return cand.casesActive;
    const ids = [...new Set(caseIds)];
    const active = new Set(
      (await this.repo.listCases(ws, owner)).filter((c) => c.status === 'active').map((c) => c.id),
    );
    if (!ids.every((id) => active.has(id))) {
      throw new ValidationError('Every case must be an active case of this owner');
    }
    return ids.length;
  }

  /** Host with the provider/model the run would really use (work route), else unchanged. */
  private effective<H extends { provider: Provider; model: string }>(host: H, route: LlmRoute | undefined): H {
    if (!route) return host;
    return { ...host, provider: route.provider, model: route.model };
  }

  /**
   * Key check. With source repos the adapter is resolved in the work context, so the key that is
   * checked (and the model that is priced) are the effective ones. No repos -> personal ctx (`repos: []`),
   * which is remapped to OpenRouter while work owners are set (AC-27).
   */
  private async probe(ws: string, host: { provider: Provider; model: string }, repos: string[]): Promise<Probe> {
    const ctx = evalLlmContext(ws, repos, host.model);
    try {
      const p = await this.llmFor(host.provider, ctx);
      return { hasKey: true, route: effectiveRoute(routeOf(p)) };
    } catch (err) {
      if (err instanceof ConfigError) return { hasKey: false, route: effectiveRoute(routeOfError(err)) };
      throw err;
    }
  }

  /** ONE bulk query -> pure history rows. */
  private async loadHistory(ws: string, models: string[], owners: OwnerRef[]): Promise<HistoryRun[]> {
    const rows = await this.repo.estimateHistoryBulk(
      ws,
      models,
      owners,
      ESTIMATE_OWNER_RUNS,
      ESTIMATE_WORKSPACE_RUNS,
    );
    return rows.flatMap((r) => {
      const run = toHistoryRun(r);
      return run ? [run] : [];
    });
  }
}
