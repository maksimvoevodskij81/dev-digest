import type { ExternalImportStatus } from "@devdigest/shared/contracts/external-findings.js";
import type { ReviewRecord } from "@devdigest/shared";
import { decisionOf, isExternal, sourceOf, type Decision } from "@/lib/external-findings";

export type DecisionCounts = Record<Decision, number>;

export type SourceGroup = { source: string; reviews: ReviewRecord[] };

/** Agent reviews (DevDigest) and external reviews (Copilot, Aikido, people). */
export function splitReviews(reviews: ReviewRecord[]): { agent: ReviewRecord[]; external: ReviewRecord[] } {
  const agent: ReviewRecord[] = [];
  const external: ReviewRecord[] = [];
  for (const r of reviews) (isExternal(r) ? external : agent).push(r);
  return { agent, external };
}

/** External reviews grouped by source, in order of first appearance. */
export function groupExternalBySource(reviews: ReviewRecord[]): SourceGroup[] {
  const groups = new Map<string, ReviewRecord[]>();
  for (const r of reviews) {
    if (!isExternal(r)) continue;
    const key = sourceOf(r);
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }
  return [...groups].map(([source, list]) => ({ source, reviews: list }));
}

/** Counts of one list of findings; pass the findings of ONE source so sources never mix (AC-62). */
export function countDecisions(findings: Parameters<typeof decisionOf>[0][]): DecisionCounts {
  const counts: DecisionCounts = { open: 0, accepted: 0, dismissed: 0 };
  for (const f of findings) counts[decisionOf(f)] += 1;
  return counts;
}

export type ReviewFilter = {
  /** Empty or missing = all sources. */
  sources?: string[];
  /** Empty or missing = all decisions. */
  decisions?: Decision[];
};

/** Keeps matching findings of matching sources; reviews stay (with fewer findings) so counts follow. */
export function applyFilter(reviews: ReviewRecord[], filter: ReviewFilter): ReviewRecord[] {
  const sources = filter.sources ?? [];
  const decisions = filter.decisions ?? [];
  return reviews
    .filter((r) => sources.length === 0 || sources.includes(sourceOf(r)))
    .map((r) =>
      decisions.length === 0
        ? r
        : { ...r, findings: r.findings.filter((f) => decisions.includes(decisionOf(f))) },
    );
}

export type EmptyReason = "no_run" | "no_findings" | "nothing_imported" | "import_failed";

/**
 * Why a source group is empty: an agent group never ran, an agent found nothing,
 * an import brought nothing, or the import failed.
 */
export function emptyReason(
  source: string,
  opts: { hasRun: boolean; importStatus?: ExternalImportStatus | null; importError?: string | null },
): EmptyReason {
  if (source === "devdigest") return opts.hasRun ? "no_findings" : "no_run";
  const st = opts.importStatus;
  const lastFailed =
    !!st?.last_error && (!st.last_success_at || (st.last_attempt_at ?? "") > st.last_success_at);
  return opts.importError || lastFailed ? "import_failed" : "nothing_imported";
}
