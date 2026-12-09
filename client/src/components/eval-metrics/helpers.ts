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

export function formatCost(v: number | null | undefined): string {
  if (v == null) return NO_DATA;
  return `$${v.toFixed(2)}`;
}

/** Drop of a metric in percentage points, e.g. 0.02 -> "2". */
export function formatPoints(drop: number): string {
  return String(Math.round(Math.abs(drop) * 1000) / 10);
}

export function formatCasesPassed(passed: number | null | undefined, total: number | null | undefined): string {
  if (passed == null || total == null) return NO_DATA;
  return `${passed}/${total}`;
}
