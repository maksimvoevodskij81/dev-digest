import type { Convention, ConventionPatch, ConventionStatus } from "@devdigest/shared/contracts/conventions";
import { githubBlobUrl } from "@/lib/github-urls";
import { RULE_MIN, RULE_MAX } from "./constants";

/** "path:12–18" (or "path:12" for a single line). */
export function evidenceLabel(c: Pick<Convention, "evidence_path" | "evidence_line_start" | "evidence_line_end">): string {
  const { evidence_path: p, evidence_line_start: a, evidence_line_end: b } = c;
  return a === b ? `${p}:${a}` : `${p}:${a}–${b}`;
}

/** GitHub blob link to the evidence on the default branch, or null when the repo is unknown. */
export function evidenceUrl(
  c: Pick<Convention, "evidence_path" | "evidence_line_start" | "evidence_line_end">,
  repoFullName: string | null | undefined,
  branch: string | null | undefined,
): string | null {
  if (!repoFullName || !branch) return null;
  return githubBlobUrl(repoFullName, branch, c.evidence_path, c.evidence_line_start, c.evidence_line_end);
}

/** 0..1 → whole percent. */
export function confidencePct(confidence: number): number {
  return Math.round(Math.max(0, Math.min(1, confidence)) * 100);
}

/** Clicking a status button toggles it: same status → back to pending. */
export function nextStatusPatch(current: ConventionStatus, clicked: "accepted" | "rejected"): ConventionPatch {
  return { status: current === clicked ? "pending" : clicked };
}

/** Rule edit is saveable when trimmed, within bounds and actually changed. */
export function canSaveRule(draft: string, original: string): boolean {
  const v = draft.trim();
  return v.length >= RULE_MIN && v.length <= RULE_MAX && v !== original.trim();
}
