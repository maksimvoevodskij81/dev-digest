/* Pure helpers for the Compare modal: bounded line diff and delta formatting. */
import { formatCost, usdAmount } from "../eval-metrics/helpers";

/** Prompt diff is skipped when either side has more lines than this (AC-45, Rev 2). */
export const MAX_DIFF_LINES = 2000;

export type DiffOp = { type: "same" | "add" | "del"; text: string };

/**
 * Line diff of two texts (LCS). Returns `null` when either side has more than
 * MAX_DIFF_LINES lines, so the caller can show both texts side by side instead.
 */
export function lineDiff(base: string, head: string): DiffOp[] | null {
  const a = base === "" ? [] : base.split("\n");
  const b = head === "" ? [] : head.split("\n");
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) return null;

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  const w = m + 1;
  const lcs = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] =
        midA[i] === midB[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
    }
  }

  const ops: DiffOp[] = a.slice(0, start).map((text) => ({ type: "same", text }));
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      ops.push({ type: "same", text: midA[i]! });
      i++;
      j++;
    } else if (lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!) {
      ops.push({ type: "del", text: midA[i++]! });
    } else {
      ops.push({ type: "add", text: midB[j++]! });
    }
  }
  while (i < n) ops.push({ type: "del", text: midA[i++]! });
  while (j < m) ops.push({ type: "add", text: midB[j++]! });
  for (const text of a.slice(endA)) ops.push({ type: "same", text });
  return ops;
}

/** Version number out of a label such as "v7" or "skill v3"; falls back to the label. */
export function versionOf(label: string): string {
  const m = /(\d+)\s*$/.exec(label);
  return m ? m[1]! : label;
}

/** Signed delta; ratios shown as percent points, cost in USD (4 decimals below one cent). Null -> "-". */
export function formatDelta(value: number | null, kind: "ratio" | "cost"): string {
  if (value === null) return "-";
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  const abs = Math.abs(value);
  return kind === "ratio" ? `${sign}${Math.round(abs * 100)}%` : `${sign}$${usdAmount(abs)}`;
}

export function formatValue(value: number | null, kind: "ratio" | "cost"): string {
  if (value === null) return "-";
  return kind === "ratio" ? `${Math.round(value * 100)}%` : formatCost(value);
}
