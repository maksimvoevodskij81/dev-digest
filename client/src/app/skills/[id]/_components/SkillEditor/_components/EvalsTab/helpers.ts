/** Keep the chosen host only while it is still linked; otherwise fall back to the first linked agent. */
export function resolveHost(chosen: string | null, linkedIds: readonly string[]): string | undefined {
  if (chosen && linkedIds.includes(chosen)) return chosen;
  return linkedIds[0];
}
