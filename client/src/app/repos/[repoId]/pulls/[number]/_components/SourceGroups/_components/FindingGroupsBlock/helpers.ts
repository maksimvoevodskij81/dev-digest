import type { FindingRecord, ReviewRecord, Severity } from "@devdigest/shared";
import type { PullFindingGroup } from "@devdigest/shared/contracts/multi-agent";
import { countedFindings, isExternal, sourceOf } from "@/lib/external-findings";

export type Member = { finding: FindingRecord; reporterKey: string; reporter: string };
export type GroupRow = { group: PullFindingGroup; members: Member[]; severity: Severity; title: Member; reporters: string[] };

const RANK: Record<Severity, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

/**
 * Groups from the server, narrowed to the findings that are still on the page (after the filters).
 * A group stays while its findings left come from 2+ reporters (an agent, or source + author).
 * `fallbackAgent` is the name shown for an agent whose name is unknown.
 */
export function buildGroupRows(groups: PullFindingGroup[], reviews: ReviewRecord[], fallbackAgent: string): GroupRow[] {
  const byId = new Map<string, Member>();
  for (const r of reviews) {
    // countedFindings = what the page counts: newest agent review, no undecided comments deleted on GitHub
    for (const f of countedFindings([r])) {
      const external = isExternal(f);
      const reporter = external ? (f.author ?? sourceOf(f)) : (r.agent_name ?? fallbackAgent);
      const reporterKey = external ? `${sourceOf(f)}:${reporter}` : `devdigest:${r.agent_id ?? r.id}`;
      byId.set(f.id, { finding: f, reporterKey, reporter });
    }
  }
  const rows: GroupRow[] = [];
  for (const group of groups) {
    const members = group.finding_ids.flatMap((id) => byId.get(id) ?? []);
    if (new Set(members.map((m) => m.reporterKey)).size < 2) continue;
    const severity = members.reduce<Severity>(
      (acc, m) => (RANK[m.finding.severity] > RANK[acc] ? m.finding.severity : acc),
      members[0]!.finding.severity,
    );
    const title = members.find((m) => !isExternal(m.finding)) ?? members[0]!;
    const reporters = [...new Map(members.map((m) => [m.reporterKey, m.reporter])).values()];
    rows.push({ group, members, severity, title, reporters });
  }
  return rows;
}
