import { MASON_SHOT_FILE_RE } from "@devdigest/shared/contracts/mason";
import { API_BASE } from "@/lib/api";

/** Address of one test screenshot; null for a name the server does not serve. `at` makes a new test load new pictures. */
export function shotUrl(ticketKey: string, child: string, file: string | undefined, at: string): string | null {
  if (!file || !MASON_SHOT_FILE_RE.test(file)) return null;
  return `${API_BASE}/mason/tickets/${encodeURIComponent(ticketKey)}/test-shots/${encodeURIComponent(child)}/${file}?at=${encodeURIComponent(at)}`;
}
