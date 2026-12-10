/**
 * Pure eval estimate, block reason, Run all plan and admission math (P-11..P-14, P-20..P-24, P-26, P-39).
 * No model, network or DB call; imports contract types and constants only.
 */
import type {
  EvalBatchItem,
  EvalBlockReason,
  EvalRunAllPlan,
  EvalRunAllPlanRow,
  EvalRunAllResult,
  EvalRunEstimate,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import type { EvalOwnerKind, Provider } from '@devdigest/shared/contracts/knowledge.js';
import {
  ERROR_MESSAGE_MAX_CHARS,
  ESTIMATE_OWNER_RUNS,
  ESTIMATE_WORKSPACE_RUNS,
  MAX_BATCH_EXECUTIONS,
  MAX_EXECUTIONS_PER_RUN,
  RUNNER_BASE_MS,
  RUNNER_GRACE_MS,
} from './constants.js';

export type Arms = 1 | 2;

/** Agents run one arm, skills run `with` and `without` (P-30). */
export function armsFor(kind: EvalOwnerKind): Arms {
  return kind === 'skill' ? 2 : 1;
}

/** executions = cases x trials x arms (P-11). */
export function executionsFor(cases: number, trials: number, arms: Arms): number {
  return cases * trials * arms;
}

/** A finished run as the bulk history query returns it. `arms` is null on runs stored before pairing. */
export interface HistoryRun {
  owner_id: string;
  model: string;
  cost_usd: number | null;
  duration_ms: number | null;
  cases_total: number;
  trials: number;
  arms: number | null;
  /** ISO timestamp; used only to order newest first. */
  started_at?: string;
}

/** An old run's executions = its cases x trials x its arms (P-12); legacy rows count as one arm. */
export function historyExecutions(run: Pick<HistoryRun, 'cases_total' | 'trials' | 'arms'>): number {
  return run.cases_total * run.trials * (run.arms === 2 ? 2 : 1);
}

export interface PerExecution {
  cost_usd: number | null;
  duration_ms: number | null;
}

/**
 * Per-execution averages = sum of run values / sum of their executions (P-12).
 * A run with null cost is left out of the cost average; a run with null duration is left out of the
 * duration average only (SA-7).
 */
export function perExecutionAverages(runs: readonly HistoryRun[]): PerExecution {
  let costSum = 0;
  let costExecs = 0;
  let durSum = 0;
  let durExecs = 0;
  for (const run of runs) {
    const execs = historyExecutions(run);
    if (execs <= 0) continue;
    if (run.cost_usd !== null) {
      costSum += run.cost_usd;
      costExecs += execs;
    }
    if (run.duration_ms !== null) {
      durSum += run.duration_ms;
      durExecs += execs;
    }
  }
  return {
    cost_usd: costExecs > 0 ? costSum / costExecs : null,
    duration_ms: durExecs > 0 ? Math.round(durSum / durExecs) : null,
  };
}

export interface PickedHistory {
  source: 'owner_model' | 'model' | 'none';
  runs: HistoryRun[];
}

function newestFirst(rows: readonly HistoryRun[]): HistoryRun[] {
  // Stable sort: rows without a timestamp keep the order the query returned them in.
  return [...rows].sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''));
}

/**
 * One bulk result -> history for one owner and model (P-12, P-13): the owner's newest <= 10 priced runs
 * with that model, else the workspace's newest <= 20 priced runs with that model, else none.
 */
export function pickHistory(
  bulkRows: readonly HistoryRun[],
  ownerId: string,
  model: string,
): PickedHistory {
  const priced = newestFirst(bulkRows.filter((r) => r.model === model && r.cost_usd !== null));
  const own = priced.filter((r) => r.owner_id === ownerId).slice(0, ESTIMATE_OWNER_RUNS);
  if (own.length > 0) return { source: 'owner_model', runs: own };
  const any = priced.slice(0, ESTIMATE_WORKSPACE_RUNS);
  if (any.length > 0) return { source: 'model', runs: any };
  return { source: 'none', runs: [] };
}

export interface BlockInput {
  noHostAgent: boolean;
  cases: number;
  missingApiKey: boolean;
  activeRunId: string | null;
  executions: number;
}

export type Blocking = { reason: EvalBlockReason; active_run_id: string | null };

/** SA-1 order: no_host_agent > no_active_cases > missing_api_key > run_active > too_many_executions. */
export function selectBlockReason(input: BlockInput): Blocking | null {
  if (input.noHostAgent) return { reason: 'no_host_agent', active_run_id: null };
  if (input.cases <= 0) return { reason: 'no_active_cases', active_run_id: null };
  if (input.missingApiKey) return { reason: 'missing_api_key', active_run_id: null };
  if (input.activeRunId !== null) return { reason: 'run_active', active_run_id: input.activeRunId };
  if (input.executions > MAX_EXECUTIONS_PER_RUN) {
    return { reason: 'too_many_executions', active_run_id: null };
  }
  return null;
}

export interface EstimateInput {
  ownerKind: EvalOwnerKind;
  ownerId: string;
  hostAgentId: string | null;
  /** Null only when the skill has no host agent. */
  provider: Provider | null;
  model: string | null;
  cases: number;
  trials: number;
  missingApiKey: boolean;
  activeRunId: string | null;
  skillDisabled: boolean;
  history: readonly HistoryRun[];
}

/** Builds the estimate answer (P-11..P-14). Provider / model are null only with `no_host_agent` (SA-1). */
export function buildEstimate(input: EstimateInput): EvalRunEstimate {
  const arms = armsFor(input.ownerKind);
  const executions = executionsFor(input.cases, input.trials, arms);
  const noHostAgent = input.provider === null || input.model === null;
  const picked: PickedHistory =
    input.model === null
      ? { source: 'none', runs: [] }
      : pickHistory(input.history, input.ownerId, input.model);
  const avg: PerExecution =
    picked.runs.length > 0
      ? perExecutionAverages(picked.runs)
      : { cost_usd: null, duration_ms: null };
  return {
    owner_kind: input.ownerKind,
    owner_id: input.ownerId,
    host_agent_id: input.hostAgentId,
    provider: input.provider,
    model: input.model,
    cases: input.cases,
    trials: input.trials,
    arms,
    executions,
    per_execution: avg,
    cost_usd: avg.cost_usd === null ? null : executions * avg.cost_usd,
    duration_ms: avg.duration_ms === null ? null : executions * avg.duration_ms,
    basis: { source: picked.source, runs_used: picked.runs.length },
    blocking: selectBlockReason({
      noHostAgent,
      cases: input.cases,
      missingApiKey: input.missingApiKey,
      activeRunId: input.activeRunId,
      executions,
    }),
    notices: input.skillDisabled ? ['skill_disabled'] : [],
  };
}

/**
 * Run all totals (P-21). Only `start` rows count; skipped rows are listed but add nothing.
 * `cost_usd` sums the owners that have history (null when none has); `cost_complete` is false when any
 * started owner has no history. `duration_ms` is the sum (runs are sequential) or null when any
 * started owner has no duration, so a partial sum is never shown as a total.
 */
export function buildRunAllPlan(
  rows: readonly EvalRunAllPlanRow[],
  activeBatchId: string | null,
): EvalRunAllPlan {
  const starts = rows.filter((r) => r.action === 'start');
  let executions = 0;
  let costSum = 0;
  let costKnown = 0;
  let durSum = 0;
  let durKnown = 0;
  for (const r of starts) {
    executions += r.estimate?.executions ?? 0;
    const cost = r.estimate?.cost_usd ?? null;
    if (cost !== null) {
      costSum += cost;
      costKnown += 1;
    }
    const dur = r.estimate?.duration_ms ?? null;
    if (dur !== null) {
      durSum += dur;
      durKnown += 1;
    }
  }
  return {
    rows: [...rows],
    totals: {
      owners_to_start: starts.length,
      executions,
      cost_usd: costKnown > 0 ? costSum : null,
      cost_complete: costKnown === starts.length,
      owners_without_history: starts.length - costKnown,
      duration_ms: starts.length > 0 && durKnown === starts.length ? durSum : null,
    },
    max_executions: MAX_BATCH_EXECUTIONS,
    active_batch_id: activeBatchId,
  };
}

/** P-26: more than 500 executions over the prepared (frozen) runs is rejected. */
export function exceedsBatchCap(prepared: readonly { executions: number }[]): boolean {
  return prepared.reduce((sum, p) => sum + p.executions, 0) > MAX_BATCH_EXECUTIONS;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Name order: case-insensitive first, then exact text, then id, so the order is deterministic. */
function compareNames(a: { name: string; id: string }, b: { name: string; id: string }): number {
  return (
    compareText(a.name.toLowerCase(), b.name.toLowerCase()) ||
    compareText(a.name, b.name) ||
    compareText(a.id, b.id)
  );
}

/** P-24: agents by name, then skills by name. */
export function orderBatchOwners<
  T extends { owner_kind: EvalOwnerKind; owner_name: string; owner_id: string },
>(owners: readonly T[]): T[] {
  const rank = (k: EvalOwnerKind): number => (k === 'agent' ? 0 : 1);
  return [...owners].sort(
    (a, b) =>
      rank(a.owner_kind) - rank(b.owner_kind) ||
      compareNames(
        { name: a.owner_name, id: a.owner_id },
        { name: b.owner_name, id: b.owner_id },
      ),
  );
}

/** P-20: the host of the skill's latest run if still linked, else the first linked agent by name. */
export function resolveSkillHost<A extends { id: string; name: string }>(
  latestRunHostId: string | null,
  linkedAgents: readonly A[],
): A | null {
  if (latestRunHostId !== null) {
    const kept = linkedAgents.find((a) => a.id === latestRunHostId);
    if (kept) return kept;
  }
  return [...linkedAgents].sort(compareNames)[0] ?? null;
}

interface BatchOwner {
  owner_kind: EvalOwnerKind;
  owner_id: string;
  owner_name: string;
  host_agent: { id: string; name: string | null } | null;
}

export type BatchItemSource =
  | (BatchOwner & {
      outcome: 'prepared';
      run_id: string;
      executions: number;
      estimate: { cost_usd: number | null; duration_ms: number | null } | null;
    })
  | (BatchOwner & { outcome: 'skip'; reason: EvalBlockReason })
  | (BatchOwner & { outcome: 'error'; message: string });

/** P-23: one row per owner: queued + run id, skipped + reason, or error + message. */
export function batchItemFrom(src: BatchItemSource): EvalBatchItem {
  const base = {
    owner_kind: src.owner_kind,
    owner_id: src.owner_id,
    owner_name: src.owner_name,
    host_agent: src.host_agent,
  };
  if (src.outcome === 'prepared') {
    return {
      ...base,
      outcome: 'queued',
      reason: null,
      message: null,
      run_id: src.run_id,
      executions: src.executions,
      estimate: src.estimate,
    };
  }
  if (src.outcome === 'skip') {
    return {
      ...base,
      outcome: 'skipped',
      reason: src.reason,
      message: null,
      run_id: null,
      executions: 0,
      estimate: null,
    };
  }
  return {
    ...base,
    outcome: 'error',
    reason: null,
    message: src.message.slice(0, ERROR_MESSAGE_MAX_CHARS),
    run_id: null,
    executions: 0,
    estimate: null,
  };
}

/** The confirm answer row for a batch item. */
export function runAllRowFrom(item: EvalBatchItem): EvalRunAllResult['rows'][number] {
  return {
    owner_kind: item.owner_kind,
    owner_id: item.owner_id,
    owner_name: item.owner_name,
    outcome: item.outcome,
    run_id: item.run_id,
    reason: item.reason,
    message: item.message,
  };
}

/** SA-4: runner deadline = executions x (timeout + grace) + base. */
export function runnerDeadlineMs(executions: number, timeoutMs: number): number {
  return executions * (timeoutMs + RUNNER_GRACE_MS) + RUNNER_BASE_MS;
}

/** SA-2: the quote the user saw is stored only when its executions equal the started run's. */
export function shouldStoreQuote(
  quote: { executions: number } | null | undefined,
  executions: number,
): boolean {
  return quote !== null && quote !== undefined && quote.executions === executions;
}
