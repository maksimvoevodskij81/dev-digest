import type { ReviewRecord } from "@devdigest/shared";
import type { PrBriefLatestReview } from "../_components/OverviewTab/_components/PrBriefCard/PrBriefCard";

/**
 * Newest review run (`kind === 'review'`) for the brief card, or null.
 * `reviews` come newest-first. Blockers = CRITICAL and not dismissed
 * (same rule as ReviewRunAccordion).
 */
export function selectLatestReview(reviews: readonly ReviewRecord[] | undefined): PrBriefLatestReview | null {
  const r = (reviews ?? []).find((x) => x.kind === "review");
  if (!r || !r.verdict) return null;
  return {
    verdict: r.verdict,
    score: r.score,
    summary: r.summary,
    findingsCount: r.findings.length,
    blockers: r.findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length,
    agentName: r.agent_name ?? null,
  };
}
