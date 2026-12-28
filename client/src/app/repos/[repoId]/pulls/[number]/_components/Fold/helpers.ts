import type { FindingRecord } from "@devdigest/shared";
import { decisionOf } from "@/lib/external-findings";
import { SEVERITY_ORDER } from "../FindingsPanel/constants";

const KEY_PREFIX = "devdigest.fold.";

/** Safe on the server and when storage throws (private mode, quota); default closed. */
export function readOpen(id: string): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY_PREFIX + id) === "1";
  } catch {
    return false;
  }
}

export function writeOpen(id: string, open: boolean): void {
  try {
    globalThis.localStorage?.setItem(KEY_PREFIX + id, open ? "1" : "0");
  } catch {
    /* the choice just is not remembered */
  }
}

type Foldable = Pick<FindingRecord, "id" | "severity" | "accepted_at" | "dismissed_at">;

/**
 * Ids of findings that already had a decision when the list first saw them (or that
 * arrived decided later). A finding decided during the visit is NOT added, so its card
 * stays put for "Turn into eval case", undo and "Add to skill".
 * The ref is filled during render on purpose: the first render must already know the set.
 */
export function foldedIdsOf(
  findings: Pick<Foldable, "id" | "accepted_at" | "dismissed_at">[],
  seen: Set<string>,
  folded: Set<string>,
): Set<string> {
  for (const f of findings) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    if (decisionOf(f) !== "open") folded.add(f.id);
  }
  return folded;
}

/** Not-folded (open at first sight) before folded, then by severity; otherwise the present order. */
export function sortFindings<T extends Pick<Foldable, "id" | "severity">>(findings: T[], folded: Set<string>): T[] {
  const rank = (f: T) => (folded.has(f.id) ? 1 : 0);
  return [...findings].sort(
    (a, b) => rank(a) - rank(b) || (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9),
  );
}
