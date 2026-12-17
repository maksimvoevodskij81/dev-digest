/** Pure helpers for ConfigureRun. */
import { MULTI_AGENT_MAX_AGENTS } from "@devdigest/shared/contracts/multi-agent";

/** Toggle an id in the selection; keeps selection order, ignores adds above the max. */
export function toggleAgent(ids: string[], id: string, max = MULTI_AGENT_MAX_AGENTS): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  return ids.length >= max ? ids : [...ids, id];
}

/** "42s", "1m 05s". Null (no history) -> "-". Never "0s" for unknown. */
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "-";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  return `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, "0")}s`;
}

/** Time + cost strings for one estimate row; `fmtCost` is the shared cost formatter. */
export function formatEstimate(
  e: { duration_ms: number | null; cost_usd: number | null },
  fmtCost: (usd: number | null) => string,
): { time: string; cost: string } {
  return { time: formatDuration(e.duration_ms), cost: fmtCost(e.cost_usd) };
}
