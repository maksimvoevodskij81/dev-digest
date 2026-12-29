import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline";

export const RECENT_LIMIT = 20;

/** Recent agent runs plus any active agent run the dashboard payload has not caught up with; newest first, max 20. */
export function mergeRecentRuns(recent: readonly EvalRunSummary[], active: readonly EvalRunSummary[]): EvalRunSummary[] {
  const byId = new Map<string, EvalRunSummary>();
  for (const r of recent) byId.set(r.id, r);
  for (const r of active) if (r.owner_kind === "agent") byId.set(r.id, r);
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    .slice(0, RECENT_LIMIT);
}

/** Non-null points of a recall trend, only if a line can be drawn (>= 2 points). */
export function trendPoints(trend: readonly (number | null)[]): number[] | null {
  const pts = trend.filter((v): v is number => v != null);
  return pts.length >= 2 ? pts : null;
}

/** Error code of a failed start, narrowed to the known skip reasons. */
export const SKIP_CODES = ["no_active_cases", "missing_api_key", "run_active"] as const;
export type SkipCode = (typeof SKIP_CODES)[number];
export function toSkipCode(code: string | undefined): SkipCode | null {
  return (SKIP_CODES as readonly string[]).includes(code ?? "") ? (code as SkipCode) : null;
}

export interface Skip {
  agentId: string;
  name: string;
  code: SkipCode | "error";
  /** Raw error text, shown only for an unknown failure (code "error"). */
  message: string;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "-" : d.toISOString().slice(0, 16).replace("T", " ");
}

// ---- Run all (T21) ----------------------------------------------------------

/** Confirm is allowed only with at least one owner to start and executions within the limit. */
export function canConfirmRunAll(plan: { totals: { owners_to_start: number; executions: number }; max_executions: number }): boolean {
  return plan.totals.owners_to_start > 0 && plan.totals.executions <= plan.max_executions;
}

export interface StatusChange {
  owner: string;
  status: string;
}

/** Run statuses of a batch by run id; the baseline for `statusChanges`. */
export function runStatuses(batch: { runs: readonly { id: string; status: string }[] }): Record<string, string> {
  return Object.fromEntries(batch.runs.map((r) => [r.id, r.status]));
}

/** Runs whose status differs from `prev` (same batch only). No baseline -> nothing, so a first load
 *  or a poll without a change announces nothing. */
export function statusChanges(
  prev: Record<string, string> | null,
  batch: { runs: readonly { id: string; status: string; owner_name: string }[] },
): StatusChange[] {
  if (!prev) return [];
  return batch.runs
    .filter((r) => prev[r.id] !== undefined && prev[r.id] !== r.status)
    .map((r) => ({ owner: r.owner_name, status: r.status }));
}

/** Badge tone of a run status. */
export const STATUS_TONE: Record<string, "ok" | "warn" | "crit" | "accent"> = { done: "ok", partial: "warn", failed: "crit", running: "accent" };
