/* Pure helpers shared by the Agent Performance dashboard and the agent Stats tab. */
import type { AgentPerfRow } from "@devdigest/shared";

export type PeriodKey = "1d" | "30d" | "custom";
/** URL state: presets are rolling (from/to empty); custom holds local days YYYY-MM-DD, both inclusive. */
export interface Period {
  period: PeriodKey;
  from: string;
  to: string;
}

export const SMALL_SAMPLE = 5;
const DAY_MS = 86_400_000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parsePeriod(get: (key: string) => string | null): Period {
  const raw = get("period");
  if (raw === "custom") return { period: "custom", from: get("from") ?? "", to: get("to") ?? "" };
  return { period: raw === "1d" ? "1d" : "30d", from: "", to: "" };
}

export function periodToParams(p: Period): URLSearchParams {
  const sp = new URLSearchParams({ period: p.period });
  if (p.period === "custom") {
    sp.set("from", p.from);
    sp.set("to", p.to);
  }
  return sp;
}

/** Local midnight of a YYYY-MM-DD day, or null for a missing or impossible date (2026-02-31). */
function localDay(s: string): Date | null {
  const m = DAY_RE.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

/** ISO instants for the API (`from <= ran_at < to`), or null when the range is invalid. */
export function periodRange(p: Period, now: Date): { from: string; to: string } | null {
  if (p.period !== "custom") {
    const span = (p.period === "1d" ? 1 : 30) * DAY_MS;
    return { from: new Date(now.getTime() - span).toISOString(), to: now.toISOString() };
  }
  const a = localDay(p.from);
  const b = localDay(p.to);
  if (!a || !b || a > b) return null;
  // "to" = local midnight after the last day, so the last day is inclusive (also on DST days)
  return { from: a.toISOString(), to: new Date(b.getFullYear(), b.getMonth(), b.getDate() + 1).toISOString() };
}

/** Today as YYYY-MM-DD in local time (default for the custom inputs). */
export function todayLocal(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export type SortKey = "runs" | "avg_cost_usd" | "accept_rate" | "last_run_at";
export type SortDir = "asc" | "desc";

export const isSmallSample = (r: AgentPerfRow) => r.decided < SMALL_SAMPLE;

function sortValue(r: AgentPerfRow, key: SortKey): number | null {
  if (key === "last_run_at") return r.last_run_at ? Date.parse(r.last_run_at) : null;
  return r[key];
}

/** Rows without runs or without a value go last, small samples go after the others when sorting by
 *  accept rate: in both directions. */
export function sortRows(rows: AgentPerfRow[], key: SortKey, dir: SortDir): AgentPerfRow[] {
  const rank = (r: AgentPerfRow) => {
    if (r.runs === 0 || sortValue(r, key) == null) return 2;
    return key === "accept_rate" && isSmallSample(r) ? 1 : 0;
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      sign * ((sortValue(a, key) ?? 0) - (sortValue(b, key) ?? 0)) ||
      a.agent_name.localeCompare(b.agent_name),
  );
}

export const formatPct = (rate: number) => `${Math.round(rate * 100)}%`;

/** Findings with no decision yet. */
export const pendingOf = (r: AgentPerfRow) => Math.max(0, r.findings_total - r.accepted - r.dismissed);

/** Text colour of a rate that has enough decisions to be judged. */
export const rateColor = (rate: number): string => (rate >= 0.6 ? "var(--ok)" : rate >= 0.3 ? "var(--warn)" : "var(--crit)");
