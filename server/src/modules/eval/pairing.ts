/**
 * Pure skill pairing (P-31, P-33..P-38, P-45): arm configs, per-case effects, paired metrics,
 * lift and the skill compare section. No DB, no network, no model call.
 * Imports contract types and `scoring.ts` only.
 */
import type {
  EvalArm,
  EvalCaseEffect,
  EvalCompareEffect,
  EvalCompareSkill,
  EvalExecutionResult,
  EvalFrozenConfig,
  EvalMetrics,
  EvalPairing,
  EvalPairingLift,
  EvalSkillEffect,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import {
  aggregateRun,
  caseOutcome,
  type AggregateExecution,
  type CaseOutcomeValue,
  type ExecutionScore,
} from './scoring.js';

/**
 * Frozen config of one arm. `with` is the frozen config as stored (it holds ONLY the skill under
 * test, AC-60); `without` is the same config with no skill section. Nothing else differs (P-31).
 */
export function armConfig(config: EvalFrozenConfig, arm: EvalArm): EvalFrozenConfig {
  return arm === 'with' ? config : { ...config, skills: [] };
}

/** Outcome of one case in one arm over its trials: error > fail > pass (P-33). */
export function armOutcome(
  trials: readonly { pass: boolean; error?: string | null }[],
): CaseOutcomeValue {
  return caseOutcome(trials);
}

/** Per-case effect from the two arm outcomes (P-34). */
export function caseEffect(withArm: CaseOutcomeValue, withoutArm: CaseOutcomeValue): EvalSkillEffect {
  if (withArm === 'error' || withoutArm === 'error') return 'error';
  if (withArm === 'pass') return withoutArm === 'pass' ? 'no_effect_pass' : 'helped';
  return withoutArm === 'pass' ? 'hurt' : 'no_effect_fail';
}

/** One finished execution of a paired run, as `buildPairing` reads it. */
export interface PairedExecution {
  case_id: string;
  case_name: string;
  arm: EvalArm;
  score: ExecutionScore;
  cost_usd: number | null;
}

export interface PairingResult {
  pairing: EvalPairing;
  case_effects: EvalCaseEffect[];
  /** With-arm metrics over ALL with-arm executions, errors included (P-37). */
  headline: EvalMetrics;
  /** Sum over both arms; null if any execution cost is null or there is none (P-38, AC-40). */
  cost_usd: number | null;
}

interface CaseTrials {
  name: string;
  with: { pass: boolean; error: string | null }[];
  without: { pass: boolean; error: string | null }[];
}

function groupByCase(
  rows: readonly { case_id: string; case_name: string; arm: EvalArm; pass: boolean; error: string | null }[],
): Map<string, CaseTrials> {
  const byCase = new Map<string, CaseTrials>();
  for (const r of rows) {
    let entry = byCase.get(r.case_id);
    if (!entry) {
      entry = { name: r.case_name, with: [], without: [] };
      byCase.set(r.case_id, entry);
    }
    entry[r.arm].push({ pass: r.pass, error: r.error });
  }
  return byCase;
}

/** Effects of cases that have executions in BOTH arms; other cases are not paired. */
function effectsOf(byCase: Map<string, CaseTrials>): EvalCaseEffect[] {
  const out: EvalCaseEffect[] = [];
  for (const [case_id, t] of byCase) {
    if (t.with.length === 0 || t.without.length === 0) continue;
    const w = armOutcome(t.with);
    const wo = armOutcome(t.without);
    out.push({ case_id, case_name: t.name, with: w, without: wo, effect: caseEffect(w, wo) });
  }
  return out;
}

/** Effects of a stored paired run; results without an arm (agent / legacy runs) are ignored. */
export function caseEffectsFromResults(results: readonly EvalExecutionResult[]): EvalCaseEffect[] {
  const rows = results.flatMap((r) =>
    r.arm
      ? [{ case_id: r.case_id, case_name: r.case_name, arm: r.arm, pass: r.pass, error: r.error }]
      : [],
  );
  return effectsOf(groupByCase(rows));
}

function liftOf(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : a - b;
}

/** Paired metrics, lift, counts, costs and case effects of a finished paired run (P-35..P-38). */
export function buildPairing(executions: readonly PairedExecution[]): PairingResult {
  const byCase = groupByCase(
    executions.map((e) => ({
      case_id: e.case_id,
      case_name: e.case_name,
      arm: e.arm,
      pass: e.score.pass,
      error: e.score.error,
    })),
  );
  const case_effects = effectsOf(byCase);
  const errored = new Set(case_effects.filter((c) => c.effect === 'error').map((c) => c.case_id));
  const paired = new Set(case_effects.filter((c) => c.effect !== 'error').map((c) => c.case_id));

  const toAgg = (e: PairedExecution): AggregateExecution => ({
    case_id: e.case_id,
    score: e.score,
    cost_usd: e.cost_usd,
  });
  const ofArm = (arm: EvalArm) => executions.filter((e) => e.arm === arm);

  const withPaired = aggregateRun(ofArm('with').filter((e) => paired.has(e.case_id)).map(toAgg));
  const withoutPaired = aggregateRun(ofArm('without').filter((e) => paired.has(e.case_id)).map(toAgg));
  const withAll = aggregateRun(ofArm('with').map(toAgg));
  const withoutAll = aggregateRun(ofArm('without').map(toAgg));
  const both = aggregateRun(executions.map(toAgg));

  const lift: EvalPairingLift = {
    recall: liftOf(withPaired.metrics.recall, withoutPaired.metrics.recall),
    precision: liftOf(withPaired.metrics.precision, withoutPaired.metrics.precision),
    grounding_pass_rate: liftOf(
      withPaired.metrics.grounding_pass_rate,
      withoutPaired.metrics.grounding_pass_rate,
    ),
    cases_passed: withPaired.metrics.cases_passed - withoutPaired.metrics.cases_passed,
  };

  const effects = { helped: 0, hurt: 0, no_effect_pass: 0, no_effect_fail: 0, error: 0 };
  for (const c of case_effects) effects[c.effect] += 1;

  // SA-7: extra cost per case divides by the run's cases_total (all cases with executions).
  const casesTotal = byCase.size;
  const extra =
    withAll.cost_usd === null || withoutAll.cost_usd === null || casesTotal === 0
      ? null
      : (withAll.cost_usd - withoutAll.cost_usd) / casesTotal;

  return {
    pairing: {
      paired_cases: paired.size,
      excluded_cases: errored.size,
      with: withPaired.metrics,
      without: withoutPaired.metrics,
      lift,
      effects,
      cost: { with_usd: withAll.cost_usd, without_usd: withoutAll.cost_usd, extra_per_case_usd: extra },
    },
    case_effects,
    headline: withAll.metrics,
    cost_usd: both.cost_usd,
  };
}

/** What `buildSkillCompare` reads of one skill run. `pairing` null = single-arm (legacy) run. */
export interface SkillCompareSide {
  pairing: EvalPairing | null;
  case_effects: readonly EvalCaseEffect[];
  config: Pick<EvalFrozenConfig, 'agent_id'>;
}

/** Skill section of the compare view (P-45): lift deltas, effect changes, host warning. */
export function buildSkillCompare(base: SkillCompareSide, head: SkillCompareSide): EvalCompareSkill {
  const baseLift = base.pairing?.lift ?? null;
  const headLift = head.pairing?.lift ?? null;

  const baseMap = new Map(base.case_effects.map((c) => [c.case_id, c]));
  const headMap = new Map(head.case_effects.map((c) => [c.case_id, c]));
  const ids: { id: string; name: string }[] = [];
  const seen = new Set<string>();
  for (const c of [...base.case_effects, ...head.case_effects]) {
    if (seen.has(c.case_id)) continue;
    seen.add(c.case_id);
    ids.push({ id: c.case_id, name: c.case_name });
  }

  const side = (s: SkillCompareSide, map: Map<string, EvalCaseEffect>, id: string): EvalCompareEffect =>
    s.pairing === null ? 'single_arm' : (map.get(id)?.effect ?? 'absent');

  const effect_changes = ids
    .map(({ id, name }) => ({
      case_id: id,
      case_name: name,
      base: side(base, baseMap, id),
      head: side(head, headMap, id),
    }))
    .filter((c) => c.base !== c.head);

  return {
    base_lift: baseLift,
    head_lift: headLift,
    lift_deltas: {
      recall: liftOf(headLift?.recall ?? null, baseLift?.recall ?? null),
      precision: liftOf(headLift?.precision ?? null, baseLift?.precision ?? null),
      grounding_pass_rate: liftOf(headLift?.grounding_pass_rate ?? null, baseLift?.grounding_pass_rate ?? null),
    },
    effect_changes,
    host_differs: base.config.agent_id !== head.config.agent_id,
  };
}
