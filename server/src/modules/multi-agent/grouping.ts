import type {
  AttributedFinding,
  FindingGroup,
  GroupVerdict,
  MultiRunRun,
} from '@devdigest/shared/contracts/multi-agent.js';
import type { Severity } from '@devdigest/shared';
import { normalizePath, rangesOverlap } from '../eval/scoring.js';
import { GROUPABLE_KINDS, TITLE_JACCARD_MIN } from './constants.js';

const SEV_RANK: Record<Severity, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

/** Lowercase, split on non-alphanumerics, drop tokens shorter than 3 chars (NC-2). */
export function titleTokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3),
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

export function isSimilar(a: AttributedFinding, b: AttributedFinding): boolean {
  const fa = a.finding;
  const fb = b.finding;
  if (normalizePath(fa.file) !== normalizePath(fb.file)) return false;
  if (!rangesOverlap(fa.start_line, fa.end_line, fb.start_line, fb.end_line)) return false;
  return (
    fa.category === fb.category ||
    jaccard(titleTokens(fa.title), titleTokens(fb.title)) >= TITLE_JACCARD_MIN
  );
}

const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);

export function groupFindings(items: AttributedFinding[], runs: MultiRunRun[]): FindingGroup[] {
  const agentOrder = new Map<string, number>();
  runs.forEach((r, i) => r.run_id && agentOrder.set(r.run_id, i));
  const order = (x: AttributedFinding) => agentOrder.get(x.attribution.run_id) ?? runs.length;

  const sorted = items
    .filter((x) => GROUPABLE_KINDS.includes(x.finding.kind ?? 'finding'))
    .sort(
      (a, b) =>
        cmp(normalizePath(a.finding.file), normalizePath(b.finding.file)) ||
        cmp(a.finding.start_line, b.finding.start_line) ||
        cmp(a.finding.end_line, b.finding.end_line) ||
        cmp(order(a), order(b)) ||
        cmp(a.finding.id, b.finding.id),
    );

  // union-find, single link
  const parent = sorted.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      if (normalizePath(sorted[j]!.finding.file) !== normalizePath(sorted[i]!.finding.file)) break;
      if (isSimilar(sorted[i]!, sorted[j]!)) parent[find(j)] = find(i);
    }
  }
  const buckets = new Map<number, AttributedFinding[]>();
  sorted.forEach((x, i) => {
    const root = find(i);
    buckets.set(root, [...(buckets.get(root) ?? []), x]);
  });

  const groups = [...buckets.values()].map((members): FindingGroup => {
    const file = normalizePath(members[0]!.finding.file);
    const start = Math.min(...members.map((m) => m.finding.start_line));
    const end = Math.max(...members.map((m) => m.finding.end_line));
    const verdicts: GroupVerdict[] = runs.map((r) => {
      const base = { agent_id: r.agent_id, agent_name: r.agent_name, run_status: r.status };
      if (r.status !== 'done' || r.run_deleted) {
        return { ...base, verdict: 'no_result', max_severity: null, count: 0 };
      }
      const mine = members.filter((m) => m.attribution.run_id === r.run_id);
      if (mine.length === 0) return { ...base, verdict: 'did_not_flag', max_severity: null, count: 0 };
      const max = mine.reduce<Severity>(
        (acc, m) => (SEV_RANK[m.finding.severity] > SEV_RANK[acc] ? m.finding.severity : acc),
        mine[0]!.finding.severity,
      );
      return { ...base, verdict: 'flagged', max_severity: max, count: mine.length };
    });
    const flagged = verdicts.filter((v) => v.verdict === 'flagged');
    const is_conflict =
      (flagged.length > 0 && verdicts.some((v) => v.verdict === 'did_not_flag')) ||
      new Set(flagged.map((v) => v.max_severity)).size > 1;
    return {
      key: `${file}:${start}-${end}:${members[0]!.finding.id}`,
      file,
      start_line: start,
      end_line: end,
      is_conflict,
      members,
      verdicts,
    };
  });

  return groups.sort(
    (a, b) =>
      cmp(a.file, b.file) ||
      cmp(a.start_line, b.start_line) ||
      cmp(a.end_line, b.end_line) ||
      cmp(a.members[0]!.finding.id, b.members[0]!.finding.id),
  );
}
