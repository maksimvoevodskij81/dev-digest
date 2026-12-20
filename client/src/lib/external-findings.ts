import type { FindingRecord, ReviewRecord } from "@devdigest/shared";

/** Source label of findings made by DevDigest agents. Same value as the shared contract constant. */
export const DEVDIGEST_SOURCE = "devdigest";

/** Source label of a finding or a review; old data has none, that means DevDigest. */
export function sourceOf(item: { source?: string | null }): string {
  return item.source ?? DEVDIGEST_SOURCE;
}

export function isExternal(item: { source?: string | null }): boolean {
  return sourceOf(item) !== DEVDIGEST_SOURCE;
}

/**
 * Link to a GitHub comment, or null when it is not safe to render as a link (AC-66).
 * Only real https://github.com/ URLs pass: no javascript:, http:, or look-alike hosts.
 */
export function safeCommentUrl(url: string | null | undefined): string | null {
  if (!url || !url.startsWith("https://github.com/")) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== "github.com") return null;
    return url;
  } catch {
    return null;
  }
}

/** Decision state of a finding. */
export type Decision = "open" | "accepted" | "dismissed";

export function decisionOf(f: Pick<FindingRecord, "accepted_at" | "dismissed_at">): Decision {
  if (f.accepted_at) return "accepted";
  if (f.dismissed_at) return "dismissed";
  return "open";
}

/** A comment deleted on GitHub that nobody decided on yet: hidden from the list. */
export function isHiddenDeleted(f: Pick<FindingRecord, "accepted_at" | "dismissed_at" | "flags">): boolean {
  return f.flags?.deleted_on_github === true && decisionOf(f) === "open";
}

/**
 * Reviews that count: every external review, plus only the newest `kind='review'` DevDigest
 * review per agent (older runs of the same agent are history, not open findings).
 */
export function countedReviews(reviews: ReviewRecord[]): ReviewRecord[] {
  const latest = new Map<string | null, ReviewRecord>();
  const external: ReviewRecord[] = [];
  for (const r of reviews) {
    if (isExternal(r)) {
      external.push(r);
      continue;
    }
    if (r.kind !== "review") continue;
    const key = r.agent_id ?? null;
    const cur = latest.get(key);
    if (!cur || new Date(r.created_at).getTime() > new Date(cur.created_at).getTime()) latest.set(key, r);
  }
  return [...latest.values(), ...external];
}

/** Findings shown in totals: counted reviews, without comments deleted on GitHub that nobody decided on. */
export function countedFindings(reviews: ReviewRecord[]): FindingRecord[] {
  return countedReviews(reviews)
    .flatMap((r) => r.findings)
    .filter((f) => !isHiddenDeleted(f));
}

export type { ReviewRecord };
