import type { EvalExecutionResult } from "@devdigest/shared/contracts/eval-pipeline";

export type CaseOutcome = "pass" | "fail" | "error";

export interface CaseRow {
  case_id: string;
  case_name: string;
  outcome: CaseOutcome;
  trials: number;
  expectedMustFind: number;
  got: number;
  matched: number;
  recall: number | null;
  precision: number | null;
  invalidCitations: number;
  error: string | null;
}

/** Same rollup rule as the server `caseOutcome`: error > fail > pass; pass only if every trial passes. */
export function rollupOutcome(trials: readonly EvalExecutionResult[]): CaseOutcome {
  if (trials.some((x) => x.error)) return "error";
  if (trials.length === 0 || trials.some((x) => !x.pass)) return "fail";
  return "pass";
}

const avg = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x != null);
  return v.length === 0 ? null : v.reduce((a, b) => a + b, 0) / v.length;
};

/** One row per case, built from its trials (first-seen order). Paired runs: only the `with` arm feeds the row. */
export function toCaseRows(results: readonly EvalExecutionResult[]): CaseRow[] {
  const by = new Map<string, EvalExecutionResult[]>();
  for (const r of results.filter((x) => x.arm !== "without")) by.set(r.case_id, [...(by.get(r.case_id) ?? []), r]);
  return [...by.entries()].map(([case_id, trials]) => {
    const first = trials[0]!;
    return {
      case_id,
      case_name: first.case_name,
      outcome: rollupOutcome(trials),
      trials: trials.length,
      expectedMustFind: first.expectations.filter((e) => e.kind === "must_find").length,
      got: Math.round(trials.reduce((a, x) => a + x.findings.length, 0) / trials.length),
      matched: first.expectations.filter((e) => e.hit).length,
      recall: avg(trials.map((x) => x.recall)),
      precision: avg(trials.map((x) => x.precision)),
      invalidCitations: trials.reduce((a, x) => a + x.dropped, 0),
      error: trials.find((x) => x.error)?.error ?? null,
    };
  });
}

export function formatDuration(ms: number | null | undefined): string {
  return ms == null ? "-" : `${(ms / 1000).toFixed(1)}s`;
}

/** Estimate duration for display: "-" for null, seconds under a minute, else whole minutes ("4 min"). */
export function formatApproxDuration(ms: number | null | undefined): string {
  if (ms == null) return "-";
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`;
  return `${Math.round(ms / 60_000)} min`;
}

/** Trials of one case per arm, ordered by trial number, for the side-by-side view. */
export function trialsByArm(
  results: readonly EvalExecutionResult[],
  caseId: string,
): { trial: number; with: EvalExecutionResult | null; without: EvalExecutionResult | null }[] {
  const mine = results.filter((r) => r.case_id === caseId);
  const trials = [...new Set(mine.map((r) => r.trial))].sort((a, b) => a - b);
  return trials.map((trial) => ({
    trial,
    with: mine.find((r) => r.trial === trial && r.arm !== "without") ?? null,
    without: mine.find((r) => r.trial === trial && r.arm === "without") ?? null,
  }));
}
