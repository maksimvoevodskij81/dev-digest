import type { FindingRecord, PrFile, ReviewRecord, SmartDiff, SmartDiffRole } from "@devdigest/shared";
import { COLLAPSED_ROLES } from "./constants";

export interface GroupView {
  role: SmartDiffRole;
  files: PrFile[];
  findingFiles: number;
  collapsed: boolean;
}

/** Findings of the newest `kind='review'` review per agent (mirrors the server rule); external sources are ignored. */
export function selectLatestFindings(reviews: ReviewRecord[]): FindingRecord[] {
  const latest = new Map<string | null, ReviewRecord>();
  for (const r of reviews) {
    if (r.kind !== "review") continue;
    // external reviews (copilot, aikido...) are not an agent run: keep them out of the buckets
    if (r.source && r.source !== "devdigest") continue;
    const key = r.agent_id ?? null;
    const cur = latest.get(key);
    if (!cur || new Date(r.created_at).getTime() > new Date(cur.created_at).getTime()) {
      latest.set(key, r);
    }
  }
  return [...latest.values()].flatMap((r) => r.findings);
}

/** The group that holds `path` (null when no group has it). */
export function groupForPath<G extends { files: { path: string }[] }>(groups: G[], path: string): G | null {
  return groups.find((g) => g.files.some((f) => f.path === path)) ?? null;
}

/** Maps server groups onto `pr.files`; null when any file is missing from the smart diff. */
export function buildGroupView(smart: SmartDiff, files: PrFile[]): GroupView[] | null {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const known = new Set(smart.groups.flatMap((g) => g.files.map((f) => f.path)));
  if (files.some((f) => !known.has(f.path))) return null;
  return smart.groups.map((g) => ({
    role: g.role,
    files: g.files.flatMap((sf) => {
      const pf = byPath.get(sf.path);
      return pf ? [pf] : [];
    }),
    findingFiles: g.files.filter((sf) => sf.finding_lines.length > 0).length,
    collapsed: COLLAPSED_ROLES.has(g.role),
  }));
}
