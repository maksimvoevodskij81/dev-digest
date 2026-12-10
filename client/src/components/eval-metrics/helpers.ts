/* Pure formatting for eval metrics. Null / missing -> "-". */
export const NO_DATA = "-";

/** 0..1 fraction -> "82%". */
export function formatPct(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return NO_DATA;
  return `${Math.round(v * 100)}%`;
}

/** 0..1 fraction delta -> signed percentage points: "+4.0 pts", "-2.0 pts", "0.0 pts". */
export function formatDelta(d: number | null | undefined): string {
  if (d == null || Number.isNaN(d)) return NO_DATA;
  const pts = Math.round(d * 1000) / 10;
  if (pts === 0) return "0.0 pts";
  return `${pts > 0 ? "+" : "-"}${Math.abs(pts).toFixed(1)} pts`;
}

export function deltaTone(d: number | null | undefined): "up" | "down" | "flat" {
  if (d == null || d === 0) return "flat";
  return d > 0 ? "up" : "down";
}

/** Absolute USD amount without sign: 4 decimals below one cent (eval runs cost ~$0.004), else 2. */
export function usdAmount(v: number): string {
  const abs = Math.abs(v);
  return abs > 0 && abs < 0.01 ? abs.toFixed(4) : abs.toFixed(2);
}

export function formatCost(v: number | null | undefined): string {
  if (v == null) return NO_DATA;
  return `$${usdAmount(v)}`;
}

/** Run cost fields as the API sends them (EvalRunSummary). */
export interface RunCostLike {
  cost_usd: number | null;
  cost_partial?: { known_usd: number; unknown_executions: number } | null;
}

/**
 * Run cost text: the full cost; else "≥ $x" when only part of the executions reported a cost
 * (timeouts, provider errors); else "-".
 */
export function formatRunCost(run: RunCostLike | null | undefined): string {
  if (!run) return NO_DATA;
  if (run.cost_usd != null) return formatCost(run.cost_usd);
  if (run.cost_partial) return `≥ ${formatCost(run.cost_partial.known_usd)}`;
  return NO_DATA;
}

/** Drop of a metric in percentage points, e.g. 0.02 -> "2". */
export function formatPoints(drop: number): string {
  return String(Math.round(Math.abs(drop) * 1000) / 10);
}

export function formatCasesPassed(passed: number | null | undefined, total: number | null | undefined): string {
  if (passed == null || total == null) return NO_DATA;
  return `${passed}/${total}`;
}
