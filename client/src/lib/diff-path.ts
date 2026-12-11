/** Path helpers for matching a deep-link path against the PR's diff paths. */

/** Removes exactly one leading `./` or `/` (same rule as the server). */
export function normalizeDiffPath(p: string): string {
  if (p.startsWith("./")) return p.slice(2);
  if (p.startsWith("/")) return p.slice(1);
  return p;
}

/** The ACTUAL diff path that `path` points at, or null when none matches. */
export function resolveDiffPath(path: string, diffPaths: readonly string[]): string | null {
  if (diffPaths.includes(path)) return path;
  const wanted = normalizeDiffPath(path);
  return diffPaths.find((d) => normalizeDiffPath(d) === wanted) ?? null;
}
