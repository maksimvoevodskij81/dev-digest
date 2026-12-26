import { z } from 'zod';
import { Severity, FindingCategory } from './findings.js';
import { EvalCase, EvalOwnerKind, Provider, ReviewStrategy } from './knowledge.js';
import { EvalTrendPoint } from './eval-ci.js';
import { WorkProfile, RemappedFrom } from './work-profile.js';

/**
 * Eval pipeline contracts (L06). Additive: extends `knowledge.ts` / `eval-ci.ts`
 * without changing the meaning of their fields. Identical in both `@devdigest/shared` copies.
 */

/** Limits shared by server validation and the client editor. */
export const EVAL_DIFF_MAX_CHARS = 200_000;
export const EVAL_PR_BODY_MAX_CHARS = 10_000;
/** Max executions (cases x trials x arms) summed over one Run all batch. */
export const EVAL_MAX_BATCH_EXECUTIONS = 500;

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
  /** Source label of the finding's review (copilot, aikido, devdigest...). */
  finding_source: z.string().nullish(),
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
  /** Work profile of the run (provider/model above are the effective ones). */
  profile: WorkProfile.optional(),
  remapped_from: RemappedFrom.nullable().optional(),
  /** Distinct source repos (owner/name) of the cases; drives the work context. */
  source_repos: z.array(z.string()).optional(),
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

export const EvalCaseOutcome = z.enum(['pass', 'fail', 'error', 'absent']);
export type EvalCaseOutcome = z.infer<typeof EvalCaseOutcome>;

/** Skill paired runs: the arm a result belongs to. */
export const EvalArm = z.enum(['with', 'without']);
export type EvalArm = z.infer<typeof EvalArm>;

export const EvalSkillEffect = z.enum([
  'helped',
  'hurt',
  'no_effect_pass',
  'no_effect_fail',
  'error',
]);
export type EvalSkillEffect = z.infer<typeof EvalSkillEffect>;

export const EvalPairingLift = z.object({
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  grounding_pass_rate: z.number().nullable(),
  cases_passed: z.number().int(),
});
export type EvalPairingLift = z.infer<typeof EvalPairingLift>;

export const EvalPairing = z.object({
  paired_cases: z.number().int(),
  excluded_cases: z.number().int(),
  with: EvalMetrics,
  without: EvalMetrics,
  lift: EvalPairingLift,
  effects: z.object({
    helped: z.number().int(),
    hurt: z.number().int(),
    no_effect_pass: z.number().int(),
    no_effect_fail: z.number().int(),
    error: z.number().int(),
  }),
  cost: z.object({
    with_usd: z.number().nullable(),
    without_usd: z.number().nullable(),
    extra_per_case_usd: z.number().nullable(),
  }),
});
export type EvalPairing = z.infer<typeof EvalPairing>;

export const EvalCaseEffect = z.object({
  case_id: z.string(),
  case_name: z.string(),
  with: EvalCaseOutcome,
  without: EvalCaseOutcome,
  effect: EvalSkillEffect,
});
export type EvalCaseEffect = z.infer<typeof EvalCaseEffect>;

/** Frozen host agent of a skill run (SA-5); name is null when a legacy run's agent is deleted. */
export const EvalHostAgent = z.object({ id: z.string(), name: z.string().nullable() });
export type EvalHostAgent = z.infer<typeof EvalHostAgent>;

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
  // Eval parity (additive and optional: old payloads and fixtures stay valid).
  arms: z.union([z.literal(1), z.literal(2)]).optional(),
  batch_id: z.string().nullable().optional(),
  estimate: z
    .object({ cost_usd: z.number().nullable(), duration_ms: z.number().int().nullable() })
    .nullable()
    .optional(),
  host_agent: EvalHostAgent.nullable().optional(),
  skill_disabled_at_start: z.boolean().optional(),
  pairing: EvalPairing.nullable().optional(),
  /**
   * Set only on a finished run whose cost_usd is null because some executions reported no cost
   * (timeout or provider error): known_usd is the sum of the reported part, a lower bound of the
   * real cost. cost_usd keeps its meaning (null = the full cost is unknown).
   */
  cost_partial: z
    .object({ known_usd: z.number().nonnegative(), unknown_executions: z.number().int().min(1) })
    .nullable()
    .optional(),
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
  /** null / absent = agent run or legacy single-arm skill run. */
  arm: EvalArm.nullable().optional(),
});
export type EvalExecutionResult = z.infer<typeof EvalExecutionResult>;

export const EvalRunDetail = EvalRunSummary.extend({
  config: EvalFrozenConfig,
  results: z.array(EvalExecutionResult),
  /** Empty / absent for agent and single-arm runs. */
  case_effects: z.array(EvalCaseEffect).optional(),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

export const EvalRunCreateInput = z.object({
  case_ids: z.array(z.string()).optional(),
  trials: z.number().int().min(1).max(5).optional(),
  /** Skill runs only: the agent that hosts the skill. */
  host_agent_id: z.string().optional(),
  /** The quote the user saw (SA-2); stored only when `executions` matches the started run. */
  estimate: z
    .object({
      cost_usd: z.number().nonnegative().nullable(),
      duration_ms: z.number().int().nonnegative().nullable(),
      executions: z.number().int().min(1),
    })
    .optional(),
});
export type EvalRunCreateInput = z.infer<typeof EvalRunCreateInput>;

// ---- Compare ---------------------------------------------------------------
export const EvalCompareEffect = z.union([EvalSkillEffect, z.enum(['absent', 'single_arm'])]);
export type EvalCompareEffect = z.infer<typeof EvalCompareEffect>;

export const EvalCompareSkill = z.object({
  base_lift: EvalPairingLift.nullable(),
  head_lift: EvalPairingLift.nullable(),
  lift_deltas: z.object({
    recall: z.number().nullable(),
    precision: z.number().nullable(),
    grounding_pass_rate: z.number().nullable(),
  }),
  effect_changes: z.array(
    z.object({
      case_id: z.string(),
      case_name: z.string(),
      base: EvalCompareEffect,
      head: EvalCompareEffect,
    }),
  ),
  host_differs: z.boolean(),
});
export type EvalCompareSkill = z.infer<typeof EvalCompareSkill>;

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
  skill: EvalCompareSkill.nullable().optional(),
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

export const EvalCalloutCase = z.object({ case_id: z.string(), case_name: z.string() });
export type EvalCalloutCase = z.infer<typeof EvalCalloutCase>;

export const EvalCallout = z.object({
  base_run_id: z.string().nullable(),
  head_run_id: z.string(),
  kind: z.enum(['moved', 'flat', 'dataset_changed', 'transitions_only']),
  metric: z.enum(['recall', 'precision', 'grounding_pass_rate']).nullable(),
  direction: z.enum(['up', 'down']).nullable(),
  /** Signed, 0..1 scale. */
  delta: z.number().nullable(),
  base_value: z.number().nullable(),
  head_value: z.number().nullable(),
  base_label: z.string().nullable(),
  head_label: z.string(),
  config_changes: z.array(
    z.object({ field: z.enum(['model', 'strategy', 'skills']), base: z.string(), head: z.string() }),
  ),
  dataset: z.object({ base: z.number().int().nullable(), head: z.number().int() }),
  regressed: z.array(EvalCalloutCase),
  fixed: z.array(EvalCalloutCase),
  errored: z.array(EvalCalloutCase),
  more: z.object({
    regressed: z.number().int(),
    fixed: z.number().int(),
    errored: z.number().int(),
  }),
});
export type EvalCallout = z.infer<typeof EvalCallout>;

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
  /** Agents only; null for skills and when the callout does not apply. */
  callout: EvalCallout.nullable().optional(),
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

/** SA-6: one row per skill; "never run" only when `last_run` is null. */
export const EvalDashboardSkillRow = z.object({
  skill_id: z.string(),
  name: z.string(),
  cases_active: z.number().int(),
  host_agent_name: z.string().nullable(),
  /** Latest finished run, any scope. */
  last_run: EvalRunSummary.nullable(),
  /** Latest finished full paired run: source of lift and helped/hurt. */
  last_full: EvalRunSummary.nullable(),
});
export type EvalDashboardSkillRow = z.infer<typeof EvalDashboardSkillRow>;

export const EvalWorkspaceDashboard = z.object({
  cases_total: z.number().int(),
  agents: z.array(EvalDashboardAgentRow),
  /** Agent runs only, newest 20. */
  recent_runs: z.array(EvalRunSummary),
  skills: z.array(EvalDashboardSkillRow).optional(),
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

export const EvalBlockReason = z.enum([
  ...EvalSkipReason.options,
  'too_many_executions',
  'no_host_agent',
]);
export type EvalBlockReason = z.infer<typeof EvalBlockReason>;

// ---- Estimate --------------------------------------------------------------
export const EvalEstimateQuery = z.object({
  trials: z.number().int().min(1).max(5).optional(),
  case_ids: z.array(z.string()).optional(),
  host_agent_id: z.string().optional(),
});
export type EvalEstimateQuery = z.infer<typeof EvalEstimateQuery>;

/** SA-1: provider / model are null only when `blocking.reason = 'no_host_agent'`. */
export const EvalRunEstimate = z
  .object({
    owner_kind: EvalOwnerKind,
    owner_id: z.string(),
    host_agent_id: z.string().nullable(),
    provider: Provider.nullable(),
    model: z.string().nullable(),
    cases: z.number().int(),
    trials: z.number().int(),
    arms: z.union([z.literal(1), z.literal(2)]),
    executions: z.number().int(),
    per_execution: z.object({
      cost_usd: z.number().nullable(),
      duration_ms: z.number().int().nullable(),
    }),
    cost_usd: z.number().nullable(),
    duration_ms: z.number().int().nullable(),
    basis: z.object({
      source: z.enum(['owner_model', 'model', 'none']),
      runs_used: z.number().int(),
    }),
    blocking: z
      .object({ reason: EvalBlockReason, active_run_id: z.string().nullable() })
      .nullable(),
    notices: z.array(z.enum(['skill_disabled'])),
  })
  .superRefine((e, ctx) => {
    const noHost = e.blocking?.reason === 'no_host_agent';
    if (!noHost && (e.provider === null || e.model === null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "provider and model may be null only when blocking.reason is 'no_host_agent'",
        path: [e.provider === null ? 'provider' : 'model'],
      });
    }
  });
export type EvalRunEstimate = z.infer<typeof EvalRunEstimate>;

// ---- Run all ---------------------------------------------------------------
export const EvalRunAllPlanRow = z.object({
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  owner_name: z.string(),
  host_agent: z.object({ id: z.string(), name: z.string() }).nullable(),
  action: z.enum(['start', 'skip']),
  reason: EvalBlockReason.nullable(),
  active_run_id: z.string().nullable(),
  estimate: EvalRunEstimate.nullable(),
});
export type EvalRunAllPlanRow = z.infer<typeof EvalRunAllPlanRow>;

export const EvalRunAllPlan = z.object({
  rows: z.array(EvalRunAllPlanRow),
  totals: z.object({
    owners_to_start: z.number().int(),
    executions: z.number().int(),
    cost_usd: z.number().nullable(),
    cost_complete: z.boolean(),
    owners_without_history: z.number().int(),
    duration_ms: z.number().int().nullable(),
  }),
  max_executions: z.number().int(),
  active_batch_id: z.string().nullable(),
});
export type EvalRunAllPlan = z.infer<typeof EvalRunAllPlan>;

export const EvalRunAllInput = z.object({ confirm: z.literal(true) });
export type EvalRunAllInput = z.infer<typeof EvalRunAllInput>;

export const EvalBatchOutcome = z.enum(['queued', 'skipped', 'error']);
export type EvalBatchOutcome = z.infer<typeof EvalBatchOutcome>;

export const EvalRunAllResult = z.object({
  batch_id: z.string(),
  rows: z.array(
    z.object({
      owner_kind: EvalOwnerKind,
      owner_id: z.string(),
      owner_name: z.string(),
      outcome: EvalBatchOutcome,
      run_id: z.string().nullable(),
      reason: EvalBlockReason.nullable(),
      message: z.string().nullable(),
    }),
  ),
});
export type EvalRunAllResult = z.infer<typeof EvalRunAllResult>;

// ---- Batch (SA-3) ----------------------------------------------------------
export const EvalBatchStatus = z.enum(['active', 'done', 'interrupted']);
export type EvalBatchStatus = z.infer<typeof EvalBatchStatus>;

export const EvalBatchItem = z.object({
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  owner_name: z.string(),
  host_agent: EvalHostAgent.nullable(),
  outcome: EvalBatchOutcome,
  reason: EvalBlockReason.nullable(),
  message: z.string().nullable(),
  run_id: z.string().nullable(),
  executions: z.number().int(),
  estimate: z
    .object({ cost_usd: z.number().nullable(), duration_ms: z.number().int().nullable() })
    .nullable(),
});
export type EvalBatchItem = z.infer<typeof EvalBatchItem>;

export const EvalBatch = z.object({
  batch_id: z.string(),
  status: EvalBatchStatus,
  active: z.boolean(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  max_executions: z.number().int(),
  total_executions: z.number().int(),
  items: z.array(EvalBatchItem),
  runs: z.array(EvalRunSummary),
});
export type EvalBatch = z.infer<typeof EvalBatch>;
