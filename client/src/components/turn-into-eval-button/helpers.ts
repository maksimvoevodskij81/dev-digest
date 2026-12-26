/** Pure helpers for TurnIntoEvalButton (no React). */

/** Link to the PR a case came from; null when the source PR is gone. */
export function sourceHrefFor(
  repoId: string | undefined,
  prNumber: number | null | undefined,
): string | null {
  if (!repoId || prNumber == null) return null;
  return `/repos/${encodeURIComponent(repoId)}/pulls/${prNumber}`;
}

export function ownerValue(kind: "agent" | "skill", id: string): string {
  return `${kind}:${id}`;
}

/** Inverse of ownerValue; null for the empty placeholder or a malformed value. */
export function parseOwnerValue(value: string): { kind: "agent" | "skill"; id: string } | null {
  const i = value.indexOf(":");
  if (i < 0) return null;
  const kind = value.slice(0, i);
  const id = value.slice(i + 1);
  if ((kind !== "agent" && kind !== "skill") || !id) return null;
  return { kind, id };
}
