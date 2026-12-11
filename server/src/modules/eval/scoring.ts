/**
 * Pure eval scoring (AC-34..AC-39, AC-40 cost rule). No model, network or DB call.
 * Imports contract types only.
 */
import type { EvalExpectedOutput, EvalMetrics } from '@devdigest/shared/contracts/eval-pipeline.js';

type Expectation = EvalExpectedOutput['expectations'][number];

export type FindingLabel = 'tp' | 'fp' | 'unlabeled';

/** A finding kept by the citation-grounding gate. Only file + lines matter for matching (AC-35). */
export interface ScoredFindingInput {
  file: string;
  start_line: number;
  end_line: number;
  severity: string;
  category: string;
  title: string;
}

export interface ScoreExecutionInput {
  expected: EvalExpectedOutput;
  /** Findings kept by the grounding gate. */
  findings: readonly ScoredFindingInput[];
  /** Findings dropped by the grounding gate (invalid citations). */
  dropped: number;
  /** Set when the execution failed (provider error, timeout). */
  error?: string | null;
}

export interface LabeledFinding extends ScoredFindingInput {
  /** Expectation ids this finding matched. */
  matched: string[];
  label: FindingLabel;
}

export interface ExecutionScore {
  findings: LabeledFinding[];
  expectations: { id: string; kind: Expectation['kind']; hit: boolean }[];
  must_find_total: number;
  found: number;
  missed: number;
  tp: number;
  fp: number;
  unlabeled: number;
  kept: number;
  dropped: number;
  recall: number | null;
  precision: number | null;
  grounding_pass_rate: number | null;
  pass: boolean;
  error: string | null;
}

/** Removes ONE leading `./` or `/` (AC-35). */
export function normalizePath(p: string): string {
  if (p.startsWith('./')) return p.slice(2);
  if (p.startsWith('/')) return p.slice(1);
  return p;
}

/** Inclusive ranges; each range is ordered first so start <= end (AC-35). */
export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  const [a1, a2] = aStart <= aEnd ? [aStart, aEnd] : [aEnd, aStart];
  const [b1, b2] = bStart <= bEnd ? [bStart, bEnd] : [bEnd, bStart];
  return a1 <= b2 && b1 <= a2;
}

function ratio(num: number, den: number): number | null {
  return den === 0 ? null : num / den;
}

function matches(f: ScoredFindingInput, e: Expectation): boolean {
  return (
    normalizePath(f.file) === normalizePath(e.file) &&
    rangesOverlap(f.start_line, f.end_line, e.start_line, e.end_line)
  );
}

/** Scores one execution (case x trial). AC-36, AC-37, AC-38. */
export function scoreExecution(input: ScoreExecutionInput): ExecutionScore {
  const { expected } = input;
  const mustFind = expected.expectations.filter((e) => e.kind === 'must_find');
  const mustNot = expected.expectations.filter((e) => e.kind === 'must_not_flag');

  // Errored execution: the agent produced nothing usable. All must_find are missed;
  // no precision / grounding effect; always a fail.
  if (input.error) {
    return {
      findings: [],
      expectations: expected.expectations.map((e) => ({ id: e.id, kind: e.kind, hit: false })),
      must_find_total: mustFind.length,
      found: 0,
      missed: mustFind.length,
      tp: 0,
      fp: 0,
      unlabeled: 0,
      kept: 0,
      dropped: 0,
      recall: mustFind.length === 0 ? null : 0,
      precision: null,
      grounding_pass_rate: null,
      pass: false,
      error: input.error,
    };
  }

  const foundIds = new Set<string>();
  let tp = 0;
  let fp = 0;
  let unlabeled = 0;
  let hitsMustNot = false;
  let strictExtra = false;

  const findings: LabeledFinding[] = input.findings.map((f) => {
    const hitsFind = mustFind.filter((e) => matches(f, e));
    const hitsNot = mustNot.filter((e) => matches(f, e));
    for (const e of hitsFind) foundIds.add(e.id);
    if (hitsNot.length > 0) hitsMustNot = true;

    let label: FindingLabel;
    if (hitsFind.length > 0) {
      label = 'tp'; // a must_find match wins over a must_not_flag match for the label
      tp += 1;
    } else if (hitsNot.length > 0 || expected.strict) {
      label = 'fp';
      fp += 1;
      if (expected.strict) strictExtra = true; // strict: any non-TP finding fails (AC-38)
    } else {
      label = 'unlabeled';
      unlabeled += 1;
    }
    return { ...f, matched: [...hitsFind, ...hitsNot].map((e) => e.id), label };
  });

  const found = foundIds.size;
  const kept = input.findings.length;
  const pass =
    found === mustFind.length && !hitsMustNot && !strictExtra;

  return {
    findings,
    expectations: expected.expectations.map((e) => ({
      id: e.id,
      kind: e.kind,
      hit: e.kind === 'must_find' ? foundIds.has(e.id) : findings.some((f) => f.matched.includes(e.id)),
    })),
    must_find_total: mustFind.length,
    found,
    missed: mustFind.length - found,
    tp,
    fp,
    unlabeled,
    kept,
    dropped: input.dropped,
    recall: ratio(found, mustFind.length),
    precision: ratio(tp, tp + fp),
    grounding_pass_rate: kept + input.dropped === 0 ? null : kept / (kept + input.dropped),
    pass,
    error: null,
  };
}

export type CaseOutcomeValue = 'pass' | 'fail' | 'error';

/** Rollup of a case's trials: error > fail > pass; pass only if every trial passes (AC-29, AC-38). */
export function caseOutcome(
  trials: readonly { pass: boolean; error?: string | null }[],
): CaseOutcomeValue {
  if (trials.some((t) => t.error)) return 'error';
  if (trials.length === 0 || trials.some((t) => !t.pass)) return 'fail';
  return 'pass';
}

export interface AggregateExecution {
  case_id: string;
  score: ExecutionScore;
  cost_usd: number | null;
}

export interface RunAggregate {
  metrics: EvalMetrics;
  /** Sum of execution costs; null if any execution cost is null (or there are no executions). */
  cost_usd: number | null;
}

/** Micro-averaged run metrics (AC-39) and the cost rule (AC-40). */
export function aggregateRun(executions: readonly AggregateExecution[]): RunAggregate {
  let mustFind = 0;
  let found = 0;
  let tp = 0;
  let fp = 0;
  let missed = 0;
  let unlabeled = 0;
  let kept = 0;
  let dropped = 0;
  let cost: number | null = executions.length === 0 ? null : 0;
  const byCase = new Map<string, AggregateExecution['score'][]>();

  for (const ex of executions) {
    const s = ex.score;
    mustFind += s.must_find_total;
    found += s.found;
    tp += s.tp;
    fp += s.fp;
    missed += s.missed;
    unlabeled += s.unlabeled;
    kept += s.kept;
    dropped += s.dropped;
    cost = cost === null || ex.cost_usd === null ? null : cost + ex.cost_usd;
    const list = byCase.get(ex.case_id);
    if (list) list.push(s);
    else byCase.set(ex.case_id, [s]);
  }

  let casesPassed = 0;
  for (const trials of byCase.values()) if (caseOutcome(trials) === 'pass') casesPassed += 1;

  return {
    metrics: {
      recall: ratio(found, mustFind),
      precision: ratio(tp, tp + fp),
      grounding_pass_rate: ratio(kept, kept + dropped),
      invalid_citations: dropped,
      citations_total: kept + dropped,
      tp,
      fp,
      missed,
      unlabeled,
      cases_passed: casesPassed,
      cases_total: byCase.size,
    },
    cost_usd: cost,
  };
}
