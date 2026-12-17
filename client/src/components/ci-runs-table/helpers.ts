import { formatCost as formatUsd, NO_DATA } from "../run-cost-badge/format";

/** Cost label: only null/undefined (or an invalid number) is "unknown"; a real 0 is a cost. */
export function formatCost(usd: number | null | undefined, unknownLabel: string): string {
  const s = formatUsd(usd);
  return s === NO_DATA ? unknownLabel : s;
}

/** First 7 chars of a commit SHA. */
export function shortSha(sha: string | null | undefined): string {
  return sha ? sha.slice(0, 7) : NO_DATA;
}

/** Seconds -> "45s" / "2m 05s". Null/undefined/invalid -> "—". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return NO_DATA;
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

/** github_url comes from GitHub data: link only to https URLs (blocks javascript:, http:, data:). */
export function safeHttpsUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}
