import type { SmartDiff, SmartDiffFile, SmartDiffRole } from '@devdigest/shared';
import type { FindingRow } from '../../db/rows.js';
import type { ReviewRow } from '../../db/rows.js';
import { classifyFile } from './classifier.js';
import { SMART_DIFF_ROLE_ORDER } from './constants.js';

export interface ReviewWithFindings {
  review: ReviewRow;
  findings: FindingRow[];
}

/** Keeps `kind === 'review'` rows, newest by `createdAt` per `agentId` (null agent = one bucket). */
export function selectLatestReviews<T extends { review: ReviewRow }>(rows: T[]): T[] {
  const latest = new Map<string | null, T>();
  for (const row of rows) {
    if (row.review.kind !== 'review') continue;
    // External (imported) reviews are not agent runs: they never count here.
    if ((row.review.source ?? 'devdigest') !== 'devdigest') continue;
    const key = row.review.agentId ?? null;
    const cur = latest.get(key);
    if (!cur || row.review.createdAt.getTime() > cur.review.createdAt.getTime()) {
      latest.set(key, row);
    }
  }
  return [...latest.values()];
}

/** Groups PR files by role (always all 5 groups) and attaches finding lines per file. */
export function buildSmartDiff(
  files: { path: string; additions: number; deletions: number }[],
  findings: { file: string; startLine: number }[],
): SmartDiff {
  const linesByFile = new Map<string, Set<number>>();
  for (const f of findings) {
    let set = linesByFile.get(f.file);
    if (!set) linesByFile.set(f.file, (set = new Set()));
    set.add(f.startLine);
  }

  const byRole = new Map<SmartDiffRole, SmartDiffFile[]>(
    SMART_DIFF_ROLE_ORDER.map((role) => [role, []]),
  );
  let total = 0;
  for (const file of files) {
    total += file.additions + file.deletions;
    byRole.get(classifyFile(file.path))!.push({
      path: file.path,
      pseudocode_summary: null,
      additions: file.additions,
      deletions: file.deletions,
      finding_lines: [...(linesByFile.get(file.path) ?? [])].sort((a, b) => a - b),
    });
  }

  return {
    groups: SMART_DIFF_ROLE_ORDER.map((role) => ({ role, files: byRole.get(role)! })),
    split_suggestion: { too_big: false, total_lines: total, proposed_splits: [] },
  };
}
