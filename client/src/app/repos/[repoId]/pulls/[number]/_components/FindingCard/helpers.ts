import type { FindingRecord } from "@devdigest/shared";

/** Format a finding's line range ("11" when single-line, else "11-15"). */
export function lineLabel(f: Pick<FindingRecord, "start_line" | "end_line">): string {
  return f.start_line === f.end_line ? `${f.start_line}` : `${f.start_line}-${f.end_line}`;
}

/** Flag keys (messages `externalFindings.flags.*`) that are set on an external finding. */
export function activeFlags(flags: FindingRecord["flags"]): ("edited" | "outdated" | "deleted" | "cut")[] {
  if (!flags) return [];
  const out: ("edited" | "outdated" | "deleted" | "cut")[] = [];
  if (flags.edited) out.push("edited");
  if (flags.outdated) out.push("outdated");
  if (flags.deleted_on_github) out.push("deleted");
  if (flags.body_cut) out.push("cut");
  return out;
}
