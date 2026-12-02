/** Parse an ISO timestamp for the relative "last scan" label; null when missing/invalid. */
export function scanDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : new Date(ms);
}
