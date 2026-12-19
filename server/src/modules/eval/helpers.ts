/**
 * Pure eval run / query helpers: row -> DTO, freeze, compare, overview, trend.
 * No Drizzle, no Fastify, no I/O. Row inputs are structural so this file does not import the
 * repository. Case outcome rollup always goes through `caseOutcome` (scoring.ts).
 */
import type {
  EvalAlert,
  EvalArm,
  EvalBatch,
  EvalBatchItem,
  EvalBlockReason,
  EvalCaseDetail,
  EvalCaseLastResult,
  EvalCaseOutcome,
  EvalCompare,
  EvalExecutionResult,
  EvalExpectedOutput,
  EvalFrozenConfig,
  EvalMetrics,
  EvalOwnerOverview,
  EvalPairing,
  EvalRunDetail,
  EvalRunSummary,
  EvalRunTrendPoint,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import { buildSkillCompare, caseEffectsFromResults } from './pairing.js';
import { caseOutcome } from './scoring.js';
import type { LlmContext } from '../../platform/llm-routing.js';

type OwnerKind = 'agent' | 'skill';
type Provider = EvalFrozenConfig['provider'];
type Strategy = EvalFrozenConfig['strategy'];

/** Alert threshold (AC-52): a metric that fell by at least this much vs the previous comparable run. */
export const ALERT_DROP = 0.02;
const EPS = 1e-9;

const EMPTY_METRICS: EvalMetrics = {
  recall: null,
  precision: null,
  grounding_pass_rate: null,
  invalid_citations: 0,
  citations_total: 0,
  tp: 0,
  fp: 0,
  missed: 0,
  unlabeled: 0,
  cases_passed: 0,
  cases_total: 0,
};

// ---- Row shapes (structural) ----------------------------------------------
export interface CaseRowLike {
  id: string;
  ownerKind: OwnerKind;
  ownerId: string;
  name: string;
  status: 'draft' | 'active';
  inputDiff: string | null;
  inputFiles: unknown;
  inputMeta: unknown;
  expectedOutput: unknown;
  notes: string | null;
  source: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface RunSummaryRowLike {
  id: string;
  ownerKind: OwnerKind;
  ownerId: string;
  ownerName?: string | null;
  status: EvalRunSummary['status'];
  scope: string;
  trials: number;
  datasetVersion: number;
  caseIds: unknown;
  model: string | null;
  provider: string | null;
  promptVersionLabel: string | null;
  metrics: unknown;
  costUsd: number | null;
  durationMs: number | null;
  startedAt: Date;
  finishedAt: Date | null;
  error: string | null;
  // Eval parity columns: optional so legacy rows and old fixtures stay valid.
  arms?: number | null;
  batchId?: string | null;
  estimatedCostUsd?: number | null;
  estimatedDurationMs?: number | null;
  skillDisabledAtStart?: boolean | null;
  pairing?: unknown;
  /** Frozen host agent (SA-5): `id` null for agent runs. */
  hostAgent?: { id: string | null; name: string | null } | null;
  /** Only when cost_usd is null: sum of the reported execution costs and how many had none. */
  costKnownUsd?: number | string | null;
  costUnknownExecutions?: number | string | null;
}

export interface RunDetailRowLike extends RunSummaryRowLike {
  config: unknown;
  frozenCases?: unknown;
}

export interface ResultRowLike {
  caseId: string;
  caseName: string;
  trial: number;
  findings: unknown;
  expectations: unknown;
  dropped: unknown;
  recall: number | null;
  precision: number | null;
  groundingPassRate: number | null;
  pass: boolean | null;
  costUsd: number | null;
  durationMs: number | null;
  error: string | null;
  /** null / absent = agent run or legacy single-arm skill run. */
  arm?: EvalArm | null;
}

/** One result row of the latest run that contains a case (structurally a repository `LastResultRow`). */
export interface CaseTrialResult {
  runId: string;
  runStartedAt: Date;
  trial: number;
  outcome: 'pass' | 'fail' | 'error';
  pass: boolean | null;
  /** Optional extras used for the one-line result (AC-23). */
  error?: string | null;
  gotFindings?: number | null;
}

// ---- Small parsers ---------------------------------------------------------
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

function parseExpected(v: unknown): EvalExpectedOutput {
  if (isRecord(v) && Array.isArray(v.expectations)) {
    return { expectations: v.expectations as EvalExpectedOutput['expectations'], strict: v.strict === true };
  }
  return { expectations: [], strict: false };
}

function parseMetrics(v: unknown): EvalMetrics {
  return isRecord(v) ? { ...EMPTY_METRICS, ...(v as Partial<EvalMetrics>) } : { ...EMPTY_METRICS };
}

function parseSource(v: unknown): EvalCaseDetail['source'] {
  const s = isRecord(v) ? v : {};
  const orNull = <T>(x: unknown, ok: (y: unknown) => y is T): T | null => (ok(x) ? x : null);
  const isStr = (y: unknown): y is string => typeof y === 'string';
  const isNum = (y: unknown): y is number => typeof y === 'number';
  return {
    kind: s.kind === 'finding' ? 'finding' : 'manual',
    finding_id: orNull(s.finding_id, isStr),
    review_id: orNull(s.review_id, isStr),
    pr_id: orNull(s.pr_id, isStr),
    pr_number: orNull(s.pr_number, isNum),
    repo: orNull(s.repo, isStr),
    head_sha: orNull(s.head_sha, isStr),
    decision: s.decision === 'accepted' || s.decision === 'dismissed' ? s.decision : null,
    edited: s.edited === true,
  };
}

const iso = (d: Date): string => d.toISOString();
const stringList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Prompt version shown everywhere (AC-61): `v<N>` for an agent, `skill v<N>` for a skill. */
export function promptVersionLabel(ownerKind: OwnerKind, version: number): string {
  return ownerKind === 'skill' ? `skill v${version}` : `v${version}`;
}

// ---- Cases -----------------------------------------------------------------
export function mustFindCount(expected: EvalExpectedOutput): number {
  return expected.expectations.filter((e) => e.kind === 'must_find').length;
}

/**
 * Latest result of a case for the case list (AC-15, AC-23). Rolls the trials of the latest run up
 * with `caseOutcome` (error > fail > pass). `got_findings` is read from the first trial.
 */
export function caseLastResult(
  trials: readonly CaseTrialResult[],
  expected: EvalExpectedOutput,
): EvalCaseLastResult | null {
  if (trials.length === 0) return null;
  const ordered = [...trials].sort((a, b) => a.trial - b.trial);
  const first = ordered[0]!;
  const outcome = caseOutcome(
    ordered.map((t) => ({
      pass: t.outcome === 'pass' && t.pass !== false,
      error: t.outcome === 'error' ? (t.error ?? 'error') : null,
    })),
  );
  const firstError = ordered.find((t) => t.outcome === 'error');
  return {
    run_id: first.runId,
    ran_at: iso(first.runStartedAt),
    pass: outcome === 'pass',
    expected_must_find: mustFindCount(expected),
    got_findings: first.gotFindings ?? 0,
    error: outcome === 'error' ? (firstError?.error ?? 'error') : null,
  };
}

export function toCaseDetail(row: CaseRowLike, lastResult: EvalCaseLastResult | null): EvalCaseDetail {
  const meta = isRecord(row.inputMeta) ? row.inputMeta : {};
  return {
    id: row.id,
    owner_kind: row.ownerKind,
    owner_id: row.ownerId,
    name: row.name,
    input_diff: row.inputDiff ?? '',
    input_files: row.inputFiles,
    input_meta: row.inputMeta,
    expected_output: row.expectedOutput,
    notes: row.notes,
    status: row.status,
    source: parseSource(row.source),
    expected: parseExpected(row.expectedOutput),
    pr_meta: { title: str(meta.title), body: str(meta.body) },
    created_at: iso(row.createdAt),
    updated_at: iso(row.updatedAt),
    last_result: lastResult,
  };
}

// ---- Runs ------------------------------------------------------------------
export function toRunSummary(row: RunSummaryRowLike): EvalRunSummary {
  return {
    id: row.id,
    owner_kind: row.ownerKind,
    owner_id: row.ownerId,
    owner_name: row.ownerName ?? '',
    status: row.status,
    scope: row.scope === 'subset' ? 'subset' : 'full',
    trials: row.trials,
    dataset_version: row.datasetVersion,
    case_ids: stringList(row.caseIds),
    prompt_version_label: row.promptVersionLabel ?? '',
    model: row.model ?? '',
    provider: (row.provider ?? 'openrouter') as Provider,
    metrics: parseMetrics(row.metrics),
    cost_usd: row.costUsd,
    duration_ms: row.durationMs,
    started_at: iso(row.startedAt),
    finished_at: row.finishedAt ? iso(row.finishedAt) : null,
    error: row.error,
    arms: row.arms === 2 ? 2 : 1,
    batch_id: row.batchId ?? null,
    estimate:
      row.estimatedCostUsd == null && row.estimatedDurationMs == null
        ? null
        : { cost_usd: row.estimatedCostUsd ?? null, duration_ms: row.estimatedDurationMs ?? null },
    host_agent: row.hostAgent?.id ? { id: row.hostAgent.id, name: row.hostAgent.name } : null,
    skill_disabled_at_start: row.skillDisabledAtStart === true,
    pairing: isRecord(row.pairing) ? (row.pairing as unknown as EvalPairing) : null,
    cost_partial: costPartial(row),
  };
}

const FINISHED_RUN = new Set<EvalRunSummary['status']>(['done', 'partial', 'failed']);

/**
 * Lower bound of a run's cost when cost_usd is null because some executions reported no cost
 * (timeout or provider error). Null when the full cost is known, the run is still going, or no
 * execution reported a cost at all.
 */
export function costPartial(row: Pick<RunSummaryRowLike, 'status' | 'costUsd' | 'costKnownUsd' | 'costUnknownExecutions'>): EvalRunSummary['cost_partial'] {
  if (row.costUsd != null || !FINISHED_RUN.has(row.status)) return null;
  const known = row.costKnownUsd == null ? null : Number(row.costKnownUsd);
  const unknown = Number(row.costUnknownExecutions ?? 0);
  if (known == null || !Number.isFinite(known) || unknown < 1) return null;
  return { known_usd: known, unknown_executions: unknown };
}

function toExecutionResult(r: ResultRowLike): EvalExecutionResult {
  const findings = Array.isArray(r.findings) ? (r.findings as EvalExecutionResult['findings']) : [];
  const expectations = Array.isArray(r.expectations) ? (r.expectations as EvalExecutionResult['expectations']) : [];
  const dropped = typeof r.dropped === 'number' ? r.dropped : Array.isArray(r.dropped) ? r.dropped.length : 0;
  return {
    case_id: r.caseId,
    case_name: r.caseName,
    trial: r.trial,
    findings,
    expectations,
    dropped,
    recall: r.recall,
    precision: r.precision,
    grounding_pass_rate: r.groundingPassRate,
    pass: r.pass === true,
    cost_usd: r.costUsd,
    duration_ms: r.durationMs ?? 0,
    error: r.error,
    arm: r.arm ?? null,
  };
}

/** Results ordered by case name, then trial. */
export function toExecutionResults(rows: readonly ResultRowLike[]): EvalExecutionResult[] {
  return rows
    .map(toExecutionResult)
    .sort((a, b) => a.case_name.localeCompare(b.case_name) || a.case_id.localeCompare(b.case_id) || a.trial - b.trial);
}

export function toRunDetail(row: RunDetailRowLike, results: readonly ResultRowLike[]): EvalRunDetail {
  const mapped = toExecutionResults(results);
  return {
    ...toRunSummary(row),
    config: row.config as EvalFrozenConfig,
    results: mapped,
    case_effects: caseEffectsFromResults(mapped),
  };
}

// ---- Freeze (AC-25) --------------------------------------------------------
export interface FreezeCaseInput {
  id: string;
  name: string;
  inputDiff: string | null;
  inputMeta: unknown;
  expectedOutput: unknown;
}

export interface FrozenCase {
  id: string;
  name: string;
  diff: string;
  pr_meta: { title: string; body: string };
  expected: EvalExpectedOutput;
}

/** Full content of every case in scope, as stored in `eval_runs.frozen_cases`. */
export function freezeCases(cases: readonly FreezeCaseInput[]): FrozenCase[] {
  return cases.map((c) => {
    const meta = isRecord(c.inputMeta) ? c.inputMeta : {};
    return {
      id: c.id,
      name: c.name,
      diff: c.inputDiff ?? '',
      pr_meta: { title: str(meta.title), body: str(meta.body) },
      expected: parseExpected(c.expectedOutput),
    };
  });
}

export interface FreezeConfigInput {
  agent: { id: string; provider: Provider; model: string; systemPrompt: string; strategy: Strategy; version: number };
  /** Enabled skills linked to the agent, in link order, with bodies. */
  linkedSkills: readonly { skill: { id: string; name: string; version: number; body: string } }[];
  /** Skill under test (skill owner only). */
  skill?: { id: string; version: number } | undefined;
  /**
   * Work-profile result (T9). Absent = personal run, config unchanged. `provider` / `model` are the
   * EFFECTIVE ones and replace the agent's; `remappedFrom` is what the agent was configured with.
   */
  route?: {
    profile: 'work' | 'personal';
    provider: Provider;
    model: string;
    remappedFrom: { provider: string; model: string } | null;
  } | undefined;
  /** Distinct `owner/name` source repos of the frozen cases. */
  sourceRepos?: readonly string[] | undefined;
}

/**
 * Stand-in subject for a finding-case whose repo name was not stored (the repo row was gone). It holds a real
 * PR diff, so it must not count as manual: it matches no owner and is not in the DB, so with a non-empty
 * work-owner list it classifies as work (fail safe). Not a valid GitHub name, so it never clashes with a repo.
 */
export const UNKNOWN_SOURCE_REPO = '(unknown)/(unknown)';

/** The repo a case's source points at; `UNKNOWN_SOURCE_REPO` for a finding case without one; null for manual. */
export function sourceRepoOf(source: unknown): string | null {
  if (!isRecord(source)) return null;
  const repo = source.repo;
  if (typeof repo === 'string' && repo.trim()) return repo.trim();
  return source.kind === 'finding' ? UNKNOWN_SOURCE_REPO : null;
}

/** Distinct, sorted source repos of eval cases (manual cases have none; repo-less finding cases are unknown). */
export function sourceReposOf(cases: readonly { source: unknown }[]): string[] {
  const out = new Set<string>();
  for (const c of cases) {
    const repo = sourceRepoOf(c.source);
    if (repo) out.add(repo);
  }
  return [...out].sort();
}

/** Work-profile context for an eval run. `[]` repos = personal (manual cases). Owner = text before `/`. */
export function evalLlmContext(
  workspaceId: string,
  repos: readonly string[],
  model: string,
): LlmContext {
  return {
    workspaceId,
    repos: repos.map((fullName) => ({ owner: fullName.split('/')[0] ?? '', fullName })),
    model,
    tier: 'review',
  };
}

export function freezeConfig(input: FreezeConfigInput): EvalFrozenConfig {
  const { agent, linkedSkills, skill, route, sourceRepos } = input;
  return {
    agent_id: agent.id,
    agent_version: agent.version,
    provider: route?.provider ?? agent.provider,
    model: route?.model ?? agent.model,
    system_prompt: agent.systemPrompt,
    strategy: agent.strategy,
    skills: linkedSkills.map(({ skill: s }) => ({ skill_id: s.id, name: s.name, version: s.version, body: s.body })),
    skill_under_test: skill ? { skill_id: skill.id, version: skill.version } : null,
    ...(route
      ? { profile: route.profile, remapped_from: route.remappedFrom }
      : {}),
    // Always frozen when known (also `[]` = manual only), so execute never re-reads live cases.
    ...(sourceRepos ? { source_repos: [...sourceRepos] } : {}),
  };
}

/** AC-48. Agent owner: provider, model, prompt, strategy. Skill owner: the skill version. */
export type CurrentConfig =
  | { kind: 'agent'; provider: string; model: string; system_prompt: string; strategy: string }
  | { kind: 'skill'; skill_id: string; version: number };

export function configEqualsCurrent(frozen: EvalFrozenConfig, current: CurrentConfig): boolean {
  if (current.kind === 'skill') {
    const s = frozen.skill_under_test;
    return !!s && s.skill_id === current.skill_id && s.version === current.version;
  }
  return (
    frozen.provider === current.provider &&
    frozen.model === current.model &&
    frozen.system_prompt === current.system_prompt &&
    frozen.strategy === current.strategy
  );
}

// ---- Compare (AC-45, AC-46, AC-61) ------------------------------------------
export interface CompareRun {
  summary: EvalRunSummary;
  config: EvalFrozenConfig;
  results: readonly EvalExecutionResult[];
}

const delta = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : b - a);

function outcomesByCase(results: readonly EvalExecutionResult[]): Map<string, { name: string; outcome: EvalCaseOutcome }> {
  const grouped = new Map<string, { name: string; trials: { pass: boolean; error: string | null }[] }>();
  for (const r of results) {
    // The without arm is the baseline, not the run's own outcome (P-37).
    if (r.arm === 'without') continue;
    const g = grouped.get(r.case_id);
    if (g) g.trials.push({ pass: r.pass, error: r.error });
    else grouped.set(r.case_id, { name: r.case_name, trials: [{ pass: r.pass, error: r.error }] });
  }
  const out = new Map<string, { name: string; outcome: EvalCaseOutcome }>();
  for (const [id, g] of grouped) out.set(id, { name: g.name, outcome: caseOutcome(g.trials) });
  return out;
}

function promptOf(run: CompareRun): string {
  const s = run.config.skill_under_test;
  if (run.summary.owner_kind === 'skill' && s) {
    return run.config.skills.find((k) => k.skill_id === s.skill_id)?.body ?? '';
  }
  return run.config.system_prompt;
}

function configChanges(base: CompareRun, head: CompareRun): EvalCompare['config_changes'] {
  const out: EvalCompare['config_changes'] = [];
  const push = (field: string, b: string, h: string): void => {
    if (b !== h) out.push({ field, base: b, head: h });
  };
  push('model', base.config.model, head.config.model);
  push('provider', base.config.provider, head.config.provider);
  push('strategy', base.config.strategy, head.config.strategy);
  push('agent_version', `v${base.config.agent_version}`, `v${head.config.agent_version}`);
  if (base.config.system_prompt !== head.config.system_prompt) {
    out.push({ field: 'system_prompt', base: base.summary.prompt_version_label, head: head.summary.prompt_version_label });
  }
  const b = base.config.skill_under_test;
  const h = head.config.skill_under_test;
  push('skill_under_test', b ? `v${b.version}` : 'none', h ? `v${h.version}` : 'none');

  const baseSkills = new Map(base.config.skills.map((s) => [s.skill_id, s]));
  const headSkills = new Map(head.config.skills.map((s) => [s.skill_id, s]));
  const ids = [...new Set([...baseSkills.keys(), ...headSkills.keys()])];
  for (const id of ids) {
    const bs = baseSkills.get(id);
    const hs = headSkills.get(id);
    const field = `skill ${(hs ?? bs)!.name}`;
    if (!bs) push(field, 'absent', `v${hs!.version}`);
    else if (!hs) push(field, `v${bs.version}`, 'absent');
    else if (bs.version !== hs.version) push(field, `v${bs.version}`, `v${hs.version}`);
    else if (bs.body !== hs.body) push(field, `v${bs.version}`, `v${hs.version} (body differs)`);
  }
  return out;
}

/**
 * Compares two runs. The older run (by `started_at`, then id) is always `base`, the newer `head`.
 * A case is `absent` in a run when it has no result rows there. Only changed cases are returned.
 */
export function buildCompare(a: CompareRun, b: CompareRun): EvalCompare {
  const [base, head] =
    a.summary.started_at < b.summary.started_at ||
    (a.summary.started_at === b.summary.started_at && a.summary.id <= b.summary.id)
      ? [a, b]
      : [b, a];

  const baseOut = outcomesByCase(base.results);
  const headOut = outcomesByCase(head.results);
  const caseChanges: EvalCompare['case_changes'] = [];
  for (const id of new Set([...baseOut.keys(), ...headOut.keys()])) {
    const bo = baseOut.get(id);
    const ho = headOut.get(id);
    const bv: EvalCaseOutcome = bo?.outcome ?? 'absent';
    const hv: EvalCaseOutcome = ho?.outcome ?? 'absent';
    if (bv === hv) continue;
    caseChanges.push({ case_id: id, case_name: (ho ?? bo)!.name, base: bv, head: hv });
  }
  caseChanges.sort((x, y) => x.case_name.localeCompare(y.case_name) || x.case_id.localeCompare(y.case_id));

  const bm = base.summary.metrics;
  const hm = head.summary.metrics;
  const baseIds = new Set(base.summary.case_ids);
  const headIds = new Set(head.summary.case_ids);
  const sameIds = baseIds.size === headIds.size && [...baseIds].every((id) => headIds.has(id));

  return {
    base: base.summary,
    head: head.summary,
    same_case_set: base.summary.dataset_version === head.summary.dataset_version && sameIds,
    deltas: {
      recall: delta(bm.recall, hm.recall),
      precision: delta(bm.precision, hm.precision),
      grounding_pass_rate: delta(bm.grounding_pass_rate, hm.grounding_pass_rate),
      cost_usd: delta(base.summary.cost_usd, head.summary.cost_usd),
    },
    case_changes: caseChanges,
    config_changes: configChanges(base, head),
    prompt_base: promptOf(base),
    prompt_head: promptOf(head),
    skill:
      base.summary.owner_kind === 'skill' && head.summary.owner_kind === 'skill'
        ? buildSkillCompare(
            { pairing: base.summary.pairing ?? null, case_effects: caseEffectsFromResults(base.results), config: base.config },
            { pairing: head.summary.pairing ?? null, case_effects: caseEffectsFromResults(head.results), config: head.config },
          )
        : null,
  };
}

// ---- Batch (SA-3) -------------------------------------------------------------
export interface BatchRowLike {
  id: string;
  status: EvalBatch['status'];
  maxExecutions: number;
  totalExecutions: number;
  createdAt: Date;
  finishedAt: Date | null;
}

export interface BatchItemRowLike {
  position: number;
  ownerKind: OwnerKind;
  ownerId: string;
  ownerName: string;
  hostAgentId: string | null;
  hostAgentName: string | null;
  outcome: EvalBatchItem['outcome'];
  reason: string | null;
  message: string | null;
  runId: string | null;
  executions: number;
  estimatedCostUsd: number | null;
  estimatedDurationMs: number | null;
}

/** Batch DTO: items keep every outcome (queued, skipped, error) ordered by position. */
export function toBatch(
  batch: BatchRowLike,
  items: readonly BatchItemRowLike[],
  runs: readonly RunSummaryRowLike[],
): EvalBatch {
  return {
    batch_id: batch.id,
    status: batch.status,
    active: batch.status === 'active',
    started_at: iso(batch.createdAt),
    finished_at: batch.finishedAt ? iso(batch.finishedAt) : null,
    max_executions: batch.maxExecutions,
    total_executions: batch.totalExecutions,
    items: [...items]
      .sort((a, b) => a.position - b.position)
      .map((i) => ({
        owner_kind: i.ownerKind,
        owner_id: i.ownerId,
        owner_name: i.ownerName,
        host_agent: i.hostAgentId ? { id: i.hostAgentId, name: i.hostAgentName } : null,
        outcome: i.outcome,
        reason: (i.reason as EvalBlockReason | null) ?? null,
        message: i.message,
        run_id: i.runId,
        executions: i.executions,
        estimate:
          i.estimatedCostUsd === null && i.estimatedDurationMs === null
            ? null
            : { cost_usd: i.estimatedCostUsd, duration_ms: i.estimatedDurationMs },
      })),
    runs: runs.map(toRunSummary),
  };
}

// ---- Trend + overview (AC-49, AC-52) ----------------------------------------
export interface TrendRowLike {
  id: string;
  startedAt: Date;
  datasetVersion: number;
  promptVersionLabel: string | null;
  model: string | null;
  metrics: unknown;
  trials?: number | null;
  costUsd?: number | null;
}

/** One point per row, oldest first. `pass_rate` = cases passed / cases total (0 when no cases). */
export function buildTrend(rows: readonly TrendRowLike[]): EvalRunTrendPoint[] {
  return [...rows]
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
    .map((r) => {
      const m = parseMetrics(r.metrics);
      return {
        ran_at: iso(r.startedAt),
        run_id: r.id,
        model: r.model ?? '',
        prompt_version_label: r.promptVersionLabel ?? '',
        dataset_version: r.datasetVersion,
        trials: r.trials ?? 1,
        recall: m.recall,
        precision: m.precision,
        grounding_pass_rate: m.grounding_pass_rate,
        citation_accuracy: m.grounding_pass_rate,
        pass_rate: m.cases_total === 0 ? 0 : m.cases_passed / m.cases_total,
        cost_usd: r.costUsd ?? null,
      };
    });
}

const METRICS = ['recall', 'precision', 'grounding_pass_rate'] as const;

export function buildAlerts(latest: EvalRunSummary | null, previous: EvalRunSummary | null): EvalAlert[] {
  if (!latest || !previous || latest.dataset_version !== previous.dataset_version) return [];
  const alerts: EvalAlert[] = [];
  for (const metric of METRICS) {
    const l = latest.metrics[metric];
    const p = previous.metrics[metric];
    if (l === null || p === null) continue;
    const drop = p - l;
    if (drop + EPS >= ALERT_DROP) alerts.push({ metric, drop, prompt_version_label: latest.prompt_version_label });
  }
  return alerts;
}

export interface OverviewInput {
  owner: { kind: OwnerKind; id: string; name: string };
  casesTotal: number;
  casesActive: number;
  datasetVersion: number;
  latestFull: EvalRunSummary | null;
  previousComparable: EvalRunSummary | null;
  trend: EvalRunTrendPoint[];
  history: EvalRunSummary[];
  active: EvalRunSummary | null;
}

export function buildOverview(input: OverviewInput): EvalOwnerOverview {
  const { latestFull: l, previousComparable: p } = input;
  const d = (k: (typeof METRICS)[number]): number | null => (l && p ? delta(p.metrics[k], l.metrics[k]) : null);
  return {
    owner_kind: input.owner.kind,
    owner_id: input.owner.id,
    owner_name: input.owner.name,
    cases_total: input.casesTotal,
    cases_active: input.casesActive,
    dataset_version: input.datasetVersion,
    latest_full: l,
    previous_comparable: p,
    deltas: { recall: d('recall'), precision: d('precision'), grounding_pass_rate: d('grounding_pass_rate') },
    alerts: buildAlerts(l, p),
    active_run: input.active,
    trend: input.trend,
    history: input.history,
  };
}

/** Only a work or enforced route changes what runs; with work_owners empty the configured host runs as before. */
export function isEffectiveRoute(r: { profile: string; enforced?: boolean } | undefined): boolean {
  return !!r && (r.profile === 'work' || r.enforced === true);
}
