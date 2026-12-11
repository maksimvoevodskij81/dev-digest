/** Pure helpers for TurnIntoEvalButton (no React). */

/** Link to the PR a case came from; null when the source PR is gone. */
export function sourceHrefFor(
  repoId: string | undefined,
  prNumber: number | null | undefined,
): string | null {
  if (!repoId || prNumber == null) return null;
  return `/repos/${encodeURIComponent(repoId)}/pulls/${prNumber}`;
}
