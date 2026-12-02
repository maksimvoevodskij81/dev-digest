/* Pure helpers + API shape for inline review findings in the DiffViewer. */
import type { ReactNode } from "react";
import type { FindingRecord, Severity } from "@devdigest/shared";
import { SEVERITY_RANK } from "./constants";

/** What the viewer needs to show review findings inline. */
export interface DiffFindingApi {
  findings: FindingRecord[];
  /** When false, findings are hidden. */
  show: boolean;
  renderFinding: (f: FindingRecord) => ReactNode;
}

export function findingsForFile(findings: FindingRecord[], path: string): FindingRecord[] {
  return findings.filter((f) => f.file === path);
}

/** Findings anchor to the new (RIGHT) side at their start line. */
export function findingKey(f: FindingRecord): string {
  return `RIGHT:${f.start_line}`;
}

/** Split findings into those matching a rendered line and unanchored ones. */
export function partitionFindings(
  fileFindings: FindingRecord[],
  renderedKeys: Set<string>,
): { matched: Map<string, FindingRecord[]>; unanchored: FindingRecord[] } {
  const matched = new Map<string, FindingRecord[]>();
  const unanchored: FindingRecord[] = [];
  for (const f of fileFindings) {
    const key = findingKey(f);
    if (renderedKeys.has(key)) {
      const list = matched.get(key) ?? [];
      list.push(f);
      matched.set(key, list);
    } else {
      unanchored.push(f);
    }
  }
  return { matched, unanchored };
}

export function worstSeverity(findings: FindingRecord[]): Severity | null {
  let worst: Severity | null = null;
  for (const f of findings) {
    if (worst === null || SEVERITY_RANK[f.severity] > SEVERITY_RANK[worst]) worst = f.severity;
  }
  return worst;
}
