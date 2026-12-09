import type { UnifiedDiff } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../platform/diff.js';

export interface PatchFile {
  path: string;
  patch: string | null;
}

function fileBlock(f: { path: string; patch: string }): string[] {
  return [`diff --git a/${f.path} b/${f.path}`, `--- a/${f.path}`, `+++ b/${f.path}`, f.patch];
}

/** Same assembly as `reviews/diff-loader.ts` diffFromPrFiles (files without a patch are skipped). */
export function diffTextFromPrFiles(files: PatchFile[]): string {
  const parts: string[] = [];
  for (const f of files) {
    if (!f.patch) continue;
    parts.push(...fileBlock({ path: f.path, patch: f.patch }));
  }
  return parts.join('\n');
}

/** Only the patch of one file (AC-7 fallback). Empty string when the file has no patch. */
export function reduceToFile(files: PatchFile[], path: string): string {
  return diffTextFromPrFiles(files.filter((f) => f.path === path));
}

/** New-side line numbers of `file` covered by any hunk (context + added lines). */
export function newSideLines(diff: UnifiedDiff, file: string): Set<number> {
  const out = new Set<number>();
  for (const f of diff.files) {
    if (f.path !== file) continue;
    for (const h of f.hunks) for (const n of h.newLineNumbers) out.add(n);
  }
  return out;
}

export function filesInDiff(diff: UnifiedDiff): string[] {
  return diff.files.map((f) => f.path);
}

export { parseUnifiedDiff };
