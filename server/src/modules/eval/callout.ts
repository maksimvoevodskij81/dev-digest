// Pure eval callout (P-2..P-8, P-10): a deterministic summary of the two latest comparable full
// runs. No model call, no container, no I/O.
import type {
  EvalCallout,
  EvalCalloutCase,
  EvalExecutionResult,
  EvalFrozenConfig,
  EvalRunSummary,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import { caseOutcome, type CaseOutcomeValue } from './scoring.js';

/** A metric moved less than this (0..1 scale) counts as flat (P-4). */
export const FLAT_THRESHOLD = 0.005;
/** Case names listed per transition group; the rest goes into `more` (P-7). */
export const CALLOUT_MAX_CASES = 5;

type CalloutMetric = 'recall' | 'precision' | 'grounding_pass_rate';
/** Tie order (P-2): recall, then precision, then grounding. */
const METRIC_ORDER: readonly CalloutMetric[] = ['recall', 'precision', 'grounding_pass_rate'];

/** Tolerance so that 0.505 - 0.5 (= 0.00499999...) still counts as 0.005. */
const EPS = 1e-9;

const isCompleted = (r: EvalRunSummary | null | undefined): r is EvalRunSummary =>
  !!r && r.scope === 'full' && (r.status === 'done' || r.status === 'partial');

export interface PickCalloutRunsInput {
  latestFull: EvalRunSummary | null;
  previousComparable: EvalRunSummary | null;
  previousFull: EvalRunSummary | null;
  /** A queued or running run: accepted for clarity, never used (P-10). */
  active?: EvalRunSummary | null;
}

export interface PickedCalloutRuns {
  head: EvalRunSummary | null;
  /** The AC-22 pair (same dataset version) when present, even if `previousFull` has another dataset. */
  base: EvalRunSummary | null;
  previousFull: EvalRunSummary | null;
}

/** P-10: only completed (`done` / `partial`) full runs take part; failed, subset and active runs are ignored. */
export function pickCalloutRuns(input: PickCalloutRunsInput): PickedCalloutRuns {
  const head = isCompleted(input.latestFull) ? input.latestFull : null;
  return {
    head,
    base: head && isCompleted(input.previousComparable) ? input.previousComparable : null,
    previousFull: head && isCompleted(input.previousFull) ? input.previousFull : null,
  };
}

export interface BuildCalloutInput {
  head: EvalRunSummary;
  base: EvalRunSummary | null;
  previousFull: EvalRunSummary | null;
  headConfig: EvalFrozenConfig | null;
  baseConfig: EvalFrozenConfig | null;
  headResults: readonly EvalExecutionResult[];
  baseResults: readonly EvalExecutionResult[];
}

/** `with` arm (or an agent run) only: the `without` arm is never part of a callout. */
function outcomesByCase(
  results: readonly EvalExecutionResult[],
): Map<string, { name: string; outcome: CaseOutcomeValue }> {
  const grouped = new Map<string, { name: string; trials: { pass: boolean; error: string | null }[] }>();
  for (const r of results) {
    if (r.arm === 'without') continue;
    const g = grouped.get(r.case_id);
    if (g) g.trials.push({ pass: r.pass, error: r.error });
    else grouped.set(r.case_id, { name: r.case_name, trials: [{ pass: r.pass, error: r.error }] });
  }
  const out = new Map<string, { name: string; outcome: CaseOutcomeValue }>();
  for (const [id, g] of grouped) out.set(id, { name: g.name, outcome: caseOutcome(g.trials) });
  return out;
}

const byName = (a: EvalCalloutCase, b: EvalCalloutCase): number =>
  a.case_name < b.case_name ? -1 : a.case_name > b.case_name ? 1 : a.case_id < b.case_id ? -1 : a.case_id > b.case_id ? 1 : 0;

function limited(list: EvalCalloutCase[]): { shown: EvalCalloutCase[]; more: number } {
  const sorted = [...list].sort(byName);
  return { shown: sorted.slice(0, CALLOUT_MAX_CASES), more: Math.max(0, sorted.length - CALLOUT_MAX_CASES) };
}

function skillsLabel(config: EvalFrozenConfig): string {
  // A stored config without `skills` (hand-made or very old row) reads as no skills, not a crash.
  const parts = (config.skills ?? []).map((s) => `${s.name} v${s.version}`).sort();
  return parts.length === 0 ? 'none' : parts.join(', ');
}

/** P-5: only model, strategy and skill versions are named. */
function configChanges(base: EvalFrozenConfig, head: EvalFrozenConfig): EvalCallout['config_changes'] {
  const out: EvalCallout['config_changes'] = [];
  if (base.model !== head.model) out.push({ field: 'model', base: base.model, head: head.model });
  if (base.strategy !== head.strategy) out.push({ field: 'strategy', base: base.strategy, head: head.strategy });
  const bs = skillsLabel(base);
  const hs = skillsLabel(head);
  if (bs !== hs) out.push({ field: 'skills', base: bs, head: hs });
  return out;
}

/** Pure function of two run summaries, their frozen configs and per-case results (P-8). */
export function buildCallout(input: BuildCalloutInput): EvalCallout | null {
  const { head, base, previousFull } = input;

  if (!base) {
    if (!previousFull) return null;
    // P-6: no like-for-like base. No delta, no transitions; "Open compare" uses previousFull.
    return {
      base_run_id: previousFull.id,
      head_run_id: head.id,
      kind: 'dataset_changed',
      metric: null,
      direction: null,
      delta: null,
      base_value: null,
      head_value: null,
      base_label: previousFull.prompt_version_label,
      head_label: head.prompt_version_label,
      config_changes: [],
      dataset: { base: previousFull.dataset_version, head: head.dataset_version },
      regressed: [],
      fixed: [],
      errored: [],
      more: { regressed: 0, fixed: 0, errored: 0 },
    };
  }

  // P-2 / P-3: the metric with the largest absolute delta; null metrics are skipped.
  let best: { metric: CalloutMetric; delta: number } | null = null;
  let anyMetric = false;
  for (const metric of METRIC_ORDER) {
    const b = base.metrics[metric];
    const h = head.metrics[metric];
    if (b === null || h === null) continue;
    anyMetric = true;
    const delta = h - b;
    if (best === null || Math.abs(delta) > Math.abs(best.delta) + EPS) best = { metric, delta };
  }

  let kind: EvalCallout['kind'];
  let metric: CalloutMetric | null = null;
  let direction: EvalCallout['direction'] = null;
  let delta: number | null = null;
  let baseValue: number | null = null;
  let headValue: number | null = null;
  if (!anyMetric || best === null) {
    kind = 'transitions_only';
  } else if (Math.abs(best.delta) + EPS < FLAT_THRESHOLD) {
    kind = 'flat';
  } else {
    kind = 'moved';
    metric = best.metric;
    direction = best.delta > 0 ? 'up' : 'down';
    delta = best.delta;
    baseValue = base.metrics[best.metric];
    headValue = head.metrics[best.metric];
  }

  // P-7: transitions over cases present in both runs, all trials, `without` arm ignored.
  const baseOut = outcomesByCase(input.baseResults);
  const headOut = outcomesByCase(input.headResults);
  const regressed: EvalCalloutCase[] = [];
  const fixed: EvalCalloutCase[] = [];
  const errored: EvalCalloutCase[] = [];
  for (const [id, h] of headOut) {
    const b = baseOut.get(id);
    if (!b) continue;
    const item = { case_id: id, case_name: h.name };
    if (h.outcome === 'error') {
      if (b.outcome !== 'error') errored.push(item);
    } else if (b.outcome === 'pass' && h.outcome === 'fail') regressed.push(item);
    else if (b.outcome === 'fail' && h.outcome === 'pass') fixed.push(item);
  }
  const r = limited(regressed);
  const f = limited(fixed);
  const e = limited(errored);

  return {
    base_run_id: base.id,
    head_run_id: head.id,
    kind,
    metric,
    direction,
    delta,
    base_value: baseValue,
    head_value: headValue,
    base_label: base.prompt_version_label,
    head_label: head.prompt_version_label,
    config_changes: input.baseConfig && input.headConfig ? configChanges(input.baseConfig, input.headConfig) : [],
    dataset: { base: base.dataset_version, head: head.dataset_version },
    regressed: r.shown,
    fixed: f.shown,
    errored: e.shown,
    more: { regressed: r.more, fixed: f.more, errored: e.more },
  };
}
