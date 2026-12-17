/* Pure helpers for the Project Context trace UI. */
import type { RunTrace } from "@devdigest/shared";
import type { ResolvedProjectDoc } from "@devdigest/shared/contracts/project-context";

export interface ProjectContextTotals {
  attached: number;
  skipped: number;
  /** Sum of tokens of attached docs (skipped docs count 0). */
  tokens: number;
}

export function totals(docs: readonly ResolvedProjectDoc[]): ProjectContextTotals {
  let attached = 0;
  let skipped = 0;
  let tokens = 0;
  for (const d of docs) {
    if (d.status === "attached") {
      attached += 1;
      tokens += d.tokens;
    } else {
      skipped += 1;
    }
  }
  return { attached, skipped, tokens };
}

export interface DocChip {
  path: string;
  /** null for legacy `specs_read` entries (no token info). */
  tokens: number | null;
  /** Full stored text; null when there is nothing to open. */
  text: string | null;
}

/** Config-row chips: attached docs of `project_context`, else legacy `specs_read`. */
export function chipsFor(trace: Pick<RunTrace, "project_context" | "specs_read">): DocChip[] {
  if (trace.project_context) {
    return trace.project_context
      .filter((d) => d.status === "attached")
      .map((d) => ({ path: d.path, tokens: d.tokens, text: d.text }));
  }
  return trace.specs_read.map((path) => ({ path, tokens: null, text: null }));
}
