import type { ReviewRecord } from "@devdigest/shared";
import type { PrBriefLatestReview } from "../_components/OverviewTab/_components/PrBriefCard/PrBriefCard";

/**
 * Newest review run (`kind === 'review'`) for the brief card, or null.
 * `reviews` come newest-first. Blockers = CRITICAL and not dismissed
 * (same rule as ReviewRunAccordion).
 */
export function selectLatestReview(reviews: readonly ReviewRecord[] | undefined): PrBriefLatestReview | null {
  // External reviews (Copilot, Aikido, people) have no verdict: skip them, or a newer one hides the agent verdict.
  const r = (reviews ?? []).find((x) => x.kind === "review" && (!x.source || x.source === "devdigest"));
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
