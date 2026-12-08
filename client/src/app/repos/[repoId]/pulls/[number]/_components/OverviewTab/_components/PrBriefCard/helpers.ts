import type { ReviewFocusItem } from "@devdigest/shared/contracts/brief.js";
import type { BriefMeta } from "@devdigest/shared/contracts/brief-api.js";
import { normalizeDiffPath } from "@/lib/diff-path";

/** Line of the first review-focus item for `file`, or null when there is none. */
export function firstFocusLine(file: string, focus: readonly ReviewFocusItem[]): number | null {
  const wanted = normalizeDiffPath(file);
  return focus.find((f) => normalizeDiffPath(f.file) === wanted)?.line ?? null;
}

export interface MissingLabel {
  /** i18n key inside the `brief` namespace. */
  key: "block.intent" | "block.blast" | "missing.specs" | "missing.linked_issue" | "missing.description";
  /** Blast degraded reason, only for the blast entry. */
  reason: string | null;
}

/** Labels for the "Generated without: ..." line, in the order the server reports them. */
export function missingLabelKeys(meta: Pick<BriefMeta, "missing" | "blast_reason">): MissingLabel[] {
  return meta.missing.map((m) => {
    switch (m) {
      case "intent":
        return { key: "block.intent", reason: null };
      case "blast":
        return { key: "block.blast", reason: meta.blast_reason };
      case "specs":
        return { key: "missing.specs", reason: null };
      case "linked_issue":
        return { key: "missing.linked_issue", reason: null };
      case "description":
        return { key: "missing.description", reason: null };
    }
  });
}
