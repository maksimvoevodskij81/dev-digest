import type {
  AgentEstimate,
  FindingAttribution,
  MultiRunRun,
  MultiRunRunStatus,
  MultiRunStatus,
  RunEstimate,
} from '@devdigest/shared/contracts/multi-agent.js';
import { ESTIMATE_SAMPLE } from './constants.js';

export function toRunStatus(row: { status: string | null; startedAt: Date | null }): MultiRunRunStatus {
  if (row.status === 'running' && !row.startedAt) return 'queued';
  return (row.status ?? 'running') as MultiRunRunStatus;
}

/** running if any run is queued/running; else done if >= 1 done; else failed (also for zero runs). */
export function deriveMultiRunStatus(runs: { status: MultiRunRunStatus | null }[]): MultiRunStatus {
  if (runs.some((r) => r.status === 'queued' || r.status === 'running')) return 'running';
  return runs.some((r) => r.status === 'done') ? 'done' : 'failed';
}

export interface RunRowLike {
  id: string;
  agentId: string | null;
  status: string | null;
  startedAt: Date | null;
  error: string | null;
  durationMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  findingsCount: number | null;
  grounding: string | null;
}

/**
 * One entry per stored agent id, in order; a run that no longer exists -> `run_deleted`.
 * `agentNames` holds existing agents only. Deleting an agent nulls `agent_runs.agent_id`,
 * so its run is matched by elimination: it takes the slot of an agent that no longer exists
 * (rows in creation order) and reports a null agent (AC-40).
 */
export function toMultiRunRuns(
  agentIds: string[],
  rows: RunRowLike[],
  agentNames: Record<string, string>,
): MultiRunRun[] {
  const orphans = rows.filter((r) => r.agentId === null);
  return agentIds.map((agentId) => {
    const exists = agentId in agentNames;
    const row = exists ? rows.find((r) => r.agentId === agentId) : orphans.shift();
    const agent_id = exists ? agentId : null;
    const agent_name = agentNames[agentId] ?? null;
    if (!row) {
      return {
        run_id: null, run_deleted: true, agent_id, agent_name, status: null, error: null,
        duration_ms: null, tokens_in: null, tokens_out: null, cost_usd: null, findings_count: null,
        grounding: null,
      };
    }
    return {
      run_id: row.id, run_deleted: false, agent_id, agent_name, status: toRunStatus(row),
      error: row.error, duration_ms: row.durationMs, tokens_in: row.tokensIn, tokens_out: row.tokensOut,
      cost_usd: row.costUsd, findings_count: row.findingsCount, grounding: row.grounding,
    };
  });
}

/** `agentName` is null when the agent was deleted (AC-40). */
export function toAttribution(
  findingId: string,
  reviewId: string,
  runRow: { id: string; agentId: string | null; source: 'local' | 'ci' },
  agentName: string | null,
): FindingAttribution {
  return {
    finding_id: findingId,
    review_id: reviewId,
    run_id: runRow.id,
    agent_id: runRow.agentId,
    agent_name: runRow.agentId ? agentName : null,
    source: runRow.source,
  };
}

export interface EstimateSample {
  agent_id: string;
  status: string | null;
  duration_ms: number | null;
  cost_usd: number | null;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Samples are expected newest first; only the first ESTIMATE_SAMPLE `done` ones per agent count. */
export function estimateRun(
  agentIds: string[],
  samples: EstimateSample[],
  concurrency: number,
): RunEstimate {
  const agents: AgentEstimate[] = agentIds.map((agent_id) => {
    const s = samples
      .filter((x) => x.agent_id === agent_id && x.status === 'done')
      .slice(0, ESTIMATE_SAMPLE);
    const costs = s.map((x) => x.cost_usd).filter((c): c is number => c !== null);
    const cost_partial = s.length > 0 && costs.length < s.length;
    return {
      agent_id,
      sample_size: s.length,
      mean_duration_ms: mean(s.map((x) => x.duration_ms).filter((d): d is number => d !== null)),
      mean_cost_usd: cost_partial ? null : mean(costs),
      cost_partial,
    };
  });

  let duration = 0;
  let anyDuration = false;
  for (let i = 0; i < agents.length; i += concurrency) {
    const wave = agents.slice(i, i + concurrency).flatMap((a) => (a.mean_duration_ms === null ? [] : [a.mean_duration_ms]));
    if (wave.length) {
      anyDuration = true;
      duration += Math.max(...wave);
    }
  }
  const costs = agents.flatMap((a) => (a.mean_cost_usd === null ? [] : [a.mean_cost_usd]));
  return {
    agents,
    total: {
      agents: agents.filter((a) => a.sample_size > 0).length,
      duration_ms: anyDuration ? duration : null,
      cost_usd: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
      partial: agents.some((a) => a.sample_size === 0 || a.cost_partial),
    },
  };
}
