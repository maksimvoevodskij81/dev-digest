import { z } from 'zod';
import { Severity, FindingCategory } from './findings.js';
import { EvalCase, EvalOwnerKind, Provider, ReviewStrategy } from './knowledge.js';
import { EvalTrendPoint } from './eval-ci.js';

/**
 * Eval pipeline contracts (L06). Additive: extends `knowledge.ts` / `eval-ci.ts`
 * without changing the meaning of their fields. Identical in both `@devdigest/shared` copies.
 */

/** Limits shared by server validation and the client editor. */
export const EVAL_DIFF_MAX_CHARS = 200_000;
export const EVAL_PR_BODY_MAX_CHARS = 10_000;

// ---- Expectations ----------------------------------------------------------
export const EvalExpectationKind = z.enum(['must_find', 'must_not_flag']);
export type EvalExpectationKind = z.infer<typeof EvalExpectationKind>;

export const EvalExpectation = z.object({
  id: z.string(),
  kind: EvalExpectationKind,
  file: z.string(),
  start_line: z.number().int().min(1),
  end_line: z.number().int().min(1),
  severity: Severity.nullable(),
  category: FindingCategory.nullable(),
  note: z.string().nullable(),
});
export type EvalExpectation = z.infer<typeof EvalExpectation>;

export const EvalExpectedOutput = z.object({
  expectations: z.array(EvalExpectation),
  strict: z.boolean(),
});
export type EvalExpectedOutput = z.infer<typeof EvalExpectedOutput>;

// ---- Cases -----------------------------------------------------------------
export const EvalCaseStatus = z.enum(['draft', 'active']);
export type EvalCaseStatus = z.infer<typeof EvalCaseStatus>;

export const EvalCaseSource = z.object({
  kind: z.enum(['finding', 'manual']),
  finding_id: z.string().nullable(),
  review_id: z.string().nullable(),
  pr_id: z.string().nullable(),
  pr_number: z.number().int().nullable(),
  repo: z.string().nullable(),
  head_sha: z.string().nullable(),
  decision: z.enum(['accepted', 'dismissed']).nullable(),
  /** True when the saved diff differs from the one the server rebuilt. */
  edited: z.boolean().default(false),
});
export type EvalCaseSource = z.infer<typeof EvalCaseSource>;

export const EvalCaseLastResult = z.object({
  run_id: z.string(),
  ran_at: z.string(),
  pass: z.boolean(),
  expected_must_find: z.number().int(),
  got_findings: z.number().int(),
  error: z.string().nullable(),
});
export type EvalCaseLastResult = z.infer<typeof EvalCaseLastResult>;

export const EvalCaseDetail = EvalCase.extend({
  status: EvalCaseStatus,
  source: EvalCaseSource,
  expected: EvalExpectedOutput,
  pr_meta: z.object({ title: z.string(), body: z.string() }),
  created_at: z.string(),
  updated_at: z.string(),
  last_result: EvalCaseLastResult.nullable(),
});
export type EvalCaseDetail = z.infer<typeof EvalCaseDetail>;

/** Preview built from a finding; not stored. */
export const EvalCaseDraft = EvalCaseDetail.omit({
  id: true,
  created_at: true,
  updated_at: true,
  last_result: true,
}).extend({ warnings: z.array(z.string()) });
export type EvalCaseDraft = z.infer<typeof EvalCaseDraft>;

export const EvalCaseSaveInput = z.object({
  name: z.string().min(1),
  diff: z.string().max(EVAL_DIFF_MAX_CHARS),
  pr_meta: z.object({ title: z.string(), body: z.string().max(EVAL_PR_BODY_MAX_CHARS) }),
  expected: EvalExpectedOutput,
  notes: z.string().nullable(),
  finding_id: z.string().uuid().optional(),
  preview_head_sha: z.string().optional(),
  preview_decision: z.enum(['accepted', 'dismissed']).optional(),
  confirm: z.boolean().optional(),
});
export type EvalCaseSaveInput = z.infer<typeof EvalCaseSaveInput>;

export const EvalCaseDraftResponse = z.object({
  existing_case: EvalCaseDetail.nullable(),
  draft: EvalCaseDraft.nullable(),
});
export type EvalCaseDraftResponse = z.infer<typeof EvalCaseDraftResponse>;

// ---- Runs ------------------------------------------------------------------
export const EvalRunStatus = z.enum(['queued', 'running', 'done', 'partial', 'failed']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

export const EvalFrozenConfig = z.object({
  agent_id: z.string(),
  agent_version: z.number().int(),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  strategy: ReviewStrategy,
  skills: z.array(
    z.object({
      skill_id: z.string(),
      name: z.string(),
      version: z.number().int(),
      body: z.string(),
    }),
  ),
  skill_under_test: z.object({ skill_id: z.string(), version: z.number().int() }).nullable(),
});
export type EvalFrozenConfig = z.infer<typeof EvalFrozenConfig>;

export const EvalMetrics = z.object({
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  grounding_pass_rate: z.number().nullable(),
  invalid_citations: z.number().int(),
  citations_total: z.number().int(),
  tp: z.number().int(),
  fp: z.number().int(),
  missed: z.number().int(),
  unlabeled: z.number().int(),
  cases_passed: z.number().int(),
  cases_total: z.number().int(),
});
export type EvalMetrics = z.infer<typeof EvalMetrics>;

export const EvalRunSummary = z.object({
  id: z.string(),
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  owner_name: z.string(),
  status: EvalRunStatus,
  scope: z.enum(['full', 'subset']),
  trials: z.number().int().min(1).max(5),
  dataset_version: z.number().int(),
  case_ids: z.array(z.string()),
  prompt_version_label: z.string(),
  model: z.string(),
  provider: Provider,
  metrics: EvalMetrics,
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  error: z.string().nullable(),
});
export type EvalRunSummary = z.infer<typeof EvalRunSummary>;

export const EvalExecutionResult = z.object({
  case_id: z.string(),
  case_name: z.string(),
  trial: z.number().int(),
  findings: z.array(
    z.object({
      file: z.string(),
      start_line: z.number().int(),
      end_line: z.number().int(),
      severity: Severity,
      category: z.string(),
      title: z.string(),
      /** Expectation ids this finding matched. */
      matched: z.array(z.string()),
      label: z.enum(['tp', 'fp', 'unlabeled']),
    }),
  ),
  expectations: z.array(z.object({ id: z.string(), kind: EvalExpectationKind, hit: z.boolean() })),
  dropped: z.number().int(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  grounding_pass_rate: z.number().nullable(),
  pass: z.boolean(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int(),
  error: z.string().nullable(),
});
export type EvalExecutionResult = z.infer<typeof EvalExecutionResult>;

export const EvalRunDetail = EvalRunSummary.extend({
  config: EvalFrozenConfig,
  results: z.array(EvalExecutionResult),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

export const EvalRunCreateInput = z.object({
  case_ids: z.array(z.string()).optional(),
  trials: z.number().int().min(1).max(5).optional(),
  /** Skill runs only: the agent that hosts the skill. */
  host_agent_id: z.string().optional(),
});
export type EvalRunCreateInput = z.infer<typeof EvalRunCreateInput>;

// ---- Compare ---------------------------------------------------------------
export const EvalCaseOutcome = z.enum(['pass', 'fail', 'error', 'absent']);
export type EvalCaseOutcome = z.infer<typeof EvalCaseOutcome>;

export const EvalCompare = z.object({
  base: EvalRunSummary,
  head: EvalRunSummary,
  same_case_set: z.boolean(),
  deltas: z.object({
    recall: z.number().nullable(),
    precision: z.number().nullable(),
    grounding_pass_rate: z.number().nullable(),
    cost_usd: z.number().nullable(),
  }),
  case_changes: z.array(
    z.object({
      case_id: z.string(),
      case_name: z.string(),
      base: EvalCaseOutcome,
      head: EvalCaseOutcome,
    }),
  ),
  config_changes: z.array(z.object({ field: z.string(), base: z.string(), head: z.string() })),
  prompt_base: z.string(),
  prompt_head: z.string(),
});
export type EvalCompare = z.infer<typeof EvalCompare>;

export const EvalCompareView = EvalCompare.extend({
  is_current: z.object({ base: z.boolean(), head: z.boolean() }),
});
export type EvalCompareView = z.infer<typeof EvalCompareView>;

// ---- Trends, overview, dashboard ------------------------------------------
/** Extends the starter trend point (additive); `citation_accuracy` = grounding pass rate. */
export const EvalRunTrendPoint = EvalTrendPoint.extend({
  run_id: z.string(),
  model: z.string(),
  prompt_version_label: z.string(),
  dataset_version: z.number().int(),
  trials: z.number().int(),
  grounding_pass_rate: z.number().nullable(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
});
export type EvalRunTrendPoint = z.infer<typeof EvalRunTrendPoint>;

export const EvalAlert = z.object({
  metric: z.enum(['recall', 'precision', 'grounding_pass_rate']),
  drop: z.number(),
  prompt_version_label: z.string(),
});
export type EvalAlert = z.infer<typeof EvalAlert>;

export const EvalOwnerOverview = z.object({
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  owner_name: z.string(),
  cases_total: z.number().int(),
  cases_active: z.number().int(),
  dataset_version: z.number().int(),
  latest_full: EvalRunSummary.nullable(),
  previous_comparable: EvalRunSummary.nullable(),
  deltas: z.object({
    recall: z.number().nullable(),
    precision: z.number().nullable(),
    grounding_pass_rate: z.number().nullable(),
  }),
  alerts: z.array(EvalAlert),
  active_run: EvalRunSummary.nullable(),
  trend: z.array(EvalRunTrendPoint),
  /** Newest 50. */
  history: z.array(EvalRunSummary),
});
export type EvalOwnerOverview = z.infer<typeof EvalOwnerOverview>;

export const EvalDashboardAgentRow = z.object({
  agent_id: z.string(),
  name: z.string(),
  model: z.string(),
  enabled: z.boolean(),
  cases_active: z.number().int(),
  last_full: EvalRunSummary.nullable(),
  recall_trend: z.array(z.number().nullable()),
});
export type EvalDashboardAgentRow = z.infer<typeof EvalDashboardAgentRow>;

export const EvalWorkspaceDashboard = z.object({
  cases_total: z.number().int(),
  agents: z.array(EvalDashboardAgentRow),
  /** Agent runs only, newest 20. */
  recent_runs: z.array(EvalRunSummary),
});
export type EvalWorkspaceDashboard = z.infer<typeof EvalWorkspaceDashboard>;

// ---- Misc ------------------------------------------------------------------
export const EvalSkipReason = z.enum(['no_active_cases', 'missing_api_key', 'run_active']);
export type EvalSkipReason = z.infer<typeof EvalSkipReason>;

export const EvalPromoteResult = z.object({
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  new_version: z.number(),
});
export type EvalPromoteResult = z.infer<typeof EvalPromoteResult>;
