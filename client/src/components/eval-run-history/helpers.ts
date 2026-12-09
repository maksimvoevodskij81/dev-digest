import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline";

export const MAX_SELECTED = 2;

/** Toggle a run id; a third selection is ignored (AC-44). */
export function toggleSelection(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  if (selected.length >= MAX_SELECTED) return [...selected];
  return [...selected, id];
}

/** Older run is the base, newer the head. */
export function orderForCompare(runs: readonly EvalRunSummary[], ids: readonly string[]): [string, string] | null {
  if (ids.length !== MAX_SELECTED) return null;
  const picked = ids.map((id) => runs.find((r) => r.id === id));
  if (picked.some((r) => !r)) return null;
  const [a, b] = picked as EvalRunSummary[];
  return Date.parse(a!.started_at) <= Date.parse(b!.started_at) ? [a!.id, b!.id] : [b!.id, a!.id];
}

/** "2026-05-29 09:14" (UTC, stable). */
export function formatRanAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toISOString().slice(0, 16).replace("T", " ");
}
