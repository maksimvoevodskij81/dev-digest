import type { EvalRunTrendPoint } from "@devdigest/shared/contracts/eval-pipeline";

export interface DatasetSegment {
  dataset_version: number;
  points: EvalRunTrendPoint[];
}

/** Chronological points -> runs of consecutive points with the same dataset version.
 *  A line is drawn inside a segment only, never across a boundary (AC-51). */
export function splitByDataset(points: readonly EvalRunTrendPoint[]): DatasetSegment[] {
  const sorted = [...points].sort((a, b) => Date.parse(a.ran_at) - Date.parse(b.ran_at));
  const out: DatasetSegment[] = [];
  for (const p of sorted) {
    const last = out[out.length - 1];
    if (last && last.dataset_version === p.dataset_version) last.points.push(p);
    else out.push({ dataset_version: p.dataset_version, points: [p] });
  }
  return out;
}

/** Distinct dataset versions in order of appearance: "v1, v2". */
export function datasetVersions(points: readonly EvalRunTrendPoint[]): string {
  const seen: number[] = [];
  for (const seg of splitByDataset(points)) if (!seen.includes(seg.dataset_version)) seen.push(seg.dataset_version);
  return seen.map((v) => `v${v}`).join(", ");
}

export const hasMixedDatasets = (points: readonly EvalRunTrendPoint[]) =>
  new Set(points.map((p) => p.dataset_version)).size > 1;

/** Lower bound of the y axis: a tenth below the smallest value, never below 0. */
export function yMinFor(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return Math.max(0, Math.floor((Math.min(...values) - 0.05) * 10) / 10);
}

export function formatRanAt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "-" : d.toISOString().slice(0, 16).replace("T", " ");
}
