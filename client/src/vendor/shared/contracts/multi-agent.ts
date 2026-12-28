import { z } from 'zod';
import { Severity } from './findings.js';
import { FindingRecord, ReviewRunResponse } from './review-api.js';

/** Multi-agent review (run several agents on one PR and compare). */

export const MULTI_AGENT_CONCURRENCY = 3;
export const MULTI_AGENT_MAX_AGENTS = 5;

/**
 * Where a finding came from. The ONLY shape the CI export feature reads.
 * Additive changes only after merge.
 */
export const FindingAttribution = z.object({
  finding_id: z.string(),
  review_id: z.string(),
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  source: z.enum(['local', 'ci']),
});
export type FindingAttribution = z.infer<typeof FindingAttribution>;

export const MultiRunRunStatus = z.enum(['queued', 'running', 'done', 'failed', 'cancelled']);
export type MultiRunRunStatus = z.infer<typeof MultiRunRunStatus>;

export const MultiRunStatus = z.enum(['running', 'done', 'failed']);
export type MultiRunStatus = z.infer<typeof MultiRunStatus>;

/** `status` is null only when `run_deleted`. */
export const MultiRunRun = z.object({
  run_id: z.string().nullable(),
  run_deleted: z.boolean(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  status: MultiRunRunStatus.nullable(),
  error: z.string().nullable(),
  duration_ms: z.number().nullable(),
  tokens_in: z.number().nullable(),
  tokens_out: z.number().nullable(),
  cost_usd: z.number().nullable(),
  findings_count: z.number().nullable(),
  grounding: z.string().nullable(),
});
export type MultiRunRun = z.infer<typeof MultiRunRun>;

export const MultiRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  ran_at: z.string(),
  status: MultiRunStatus,
  runs: z.array(MultiRunRun),
});
export type MultiRun = z.infer<typeof MultiRun>;

export const MultiRunLatest = z.object({ multi_run: MultiRun.nullable() });
export type MultiRunLatest = z.infer<typeof MultiRunLatest>;

export const AttributedFinding = z.object({
  attribution: FindingAttribution,
  finding: FindingRecord,
});
export type AttributedFinding = z.infer<typeof AttributedFinding>;

export const GroupVerdict = z.object({
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  run_status: MultiRunRunStatus.nullable(),
  verdict: z.enum(['flagged', 'did_not_flag', 'no_result']),
  max_severity: Severity.nullable(),
  count: z.number(),
});
export type GroupVerdict = z.infer<typeof GroupVerdict>;

export const FindingGroup = z.object({
  key: z.string(),
  file: z.string(),
  start_line: z.number(),
  end_line: z.number(),
  is_conflict: z.boolean(),
  members: z.array(AttributedFinding),
  verdicts: z.array(GroupVerdict),
});
export type FindingGroup = z.infer<typeof FindingGroup>;

/** Same problem seen by 2+ reporters (agents, Copilot, people) in one pull request. The client holds the findings. */
export const PullFindingGroup = z.object({
  key: z.string(),
  file: z.string(),
  start_line: z.number(),
  end_line: z.number(),
  finding_ids: z.array(z.string()),
  reporters: z.array(z.object({ source: z.string(), name: z.string() })),
});
export type PullFindingGroup = z.infer<typeof PullFindingGroup>;

export const PullFindingGroups = z.object({ groups: z.array(PullFindingGroup) });
export type PullFindingGroups = z.infer<typeof PullFindingGroups>;

export const MultiRunFindings = z.object({
  findings: z.array(AttributedFinding),
  groups: z.array(FindingGroup),
});
export type MultiRunFindings = z.infer<typeof MultiRunFindings>;

export const AgentEstimate = z.object({
  agent_id: z.string(),
  sample_size: z.number(),
  mean_duration_ms: z.number().nullable(),
  mean_cost_usd: z.number().nullable(),
  cost_partial: z.boolean(),
});
export type AgentEstimate = z.infer<typeof AgentEstimate>;

export const RunEstimate = z.object({
  agents: z.array(AgentEstimate),
  total: z.object({
    agents: z.number(),
    duration_ms: z.number().nullable(),
    cost_usd: z.number().nullable(),
    partial: z.boolean(),
  }),
});
export type RunEstimate = z.infer<typeof RunEstimate>;

export const MultiRunStartResponse = ReviewRunResponse.extend({
  multi_run_id: z.string().optional(),
});
export type MultiRunStartResponse = z.infer<typeof MultiRunStartResponse>;

/** `agent_ids` is comma-separated; the route splits it. */
export const EstimateQuery = z.object({ agent_ids: z.string() });
export type EstimateQuery = z.infer<typeof EstimateQuery>;
