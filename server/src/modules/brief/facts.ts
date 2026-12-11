import type { Intent, RepoRef } from '@devdigest/shared';
import type { BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';
import type { BriefMissingSource } from '@devdigest/shared/contracts/brief-api.js';
import { classifyFile } from '../smart-diff/classifier.js';
import { parseReferences } from '../intent/helpers.js';
import { BLAST_MISSING_REASONS, MISSING_ORDER } from './constants.js';
import { normalizeBriefPath } from './paths.js';
import type {
  BriefBlastFact,
  BriefFileFact,
  BriefLinkedIssue,
  FileHunks,
  GroundingIndex,
  HunkRange,
} from './types.js';

/**
 * Anchored hunk header. Body lines of a patch start with `+`, `-`, ` ` or `\`, so they can
 * never match (AC-31). A missing count means 1.
 */
const HUNK_HEADER_RE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@(?: .*)?$/;

/** Pure: reads ONLY hunk header lines out of a unified patch. Never returns body lines. */
export function parseHunks(patch: string | null | undefined): FileHunks {
  const out: FileHunks = { headers: [], ranges: [], firstNewStart: null };
  if (!patch) return out;
  for (const rawLine of patch.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const m = HUNK_HEADER_RE.exec(line);
    if (!m) continue;
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    out.headers.push(line);
    if (out.firstNewStart === null) out.firstNewStart = start;
    if (count > 0) out.ranges.push({ start, end: start + count - 1 } satisfies HunkRange);
  }
  return out;
}

export interface PrFileInput {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

export function buildFileFacts(prFiles: readonly PrFileInput[]): BriefFileFact[] {
  return prFiles.map((f) => ({
    path: f.path,
    role: classifyFile(f.path),
    additions: f.additions,
    deletions: f.deletions,
    hunks: parseHunks(f.patch),
  }));
}

export function totals(files: readonly BriefFileFact[]): { files: number; additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const f of files) {
    additions += f.additions;
    deletions += f.deletions;
  }
  return { files: files.length, additions, deletions };
}

/** null = no usable blast data (AC-37); `index_partial` -> fact with `partial: true`. */
export function blastFact(resp: BlastRadiusResponse | null | undefined): BriefBlastFact | null {
  if (!resp) return null;
  if (resp.reason && (BLAST_MISSING_REASONS as readonly string[]).includes(resp.reason)) return null;
  return {
    partial: resp.reason === 'index_partial',
    summary: resp.summary,
    changedSymbols: resp.changed_symbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind })),
    // `downstream` arrives in rank order; keep it (and the caller order) as is.
    downstream: resp.downstream.map((d) => ({
      symbol: d.symbol,
      callers: d.callers.map((c) => ({ name: c.name, file: c.file, line: c.line })),
      endpoints: [...d.endpoints_affected],
      crons: [...d.crons_affected],
    })),
    reason: resp.reason,
  };
}

export interface LinkedIssueRef {
  owner: string;
  name: string;
  number: number;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * First GitHub issue reference by SOURCE POSITION in the description (D11).
 * Recognition rules are Intent's (`parseReferences`); only the order differs
 * (Intent lists URLs before `#N`).
 */
export function firstLinkedIssueRef(body: string | null | undefined, repo: RepoRef): LinkedIssueRef | null {
  if (!body) return null;
  const refs = parseReferences(body, repo).filter((r) => r.kind === 'github');
  let best: { ref: LinkedIssueRef; index: number } | null = null;
  for (const r of refs) {
    if (r.kind !== 'github') continue;
    const ref: LinkedIssueRef = { owner: r.owner, name: r.name, number: r.number };
    const index = earliestIndex(body, ref, repo);
    if (index < 0) continue;
    if (!best || index < best.index) best = { ref, index };
  }
  return best?.ref ?? null;
}

function earliestIndex(body: string, ref: LinkedIssueRef, repo: RepoRef): number {
  const found: number[] = [];
  const urlRe = new RegExp(
    `https://github\\.com/${escapeRe(ref.owner)}/${escapeRe(ref.name)}/(?:issues|pull)/${ref.number}(?!\\d)`,
    'i',
  );
  const u = urlRe.exec(body);
  if (u) found.push(u.index);
  const sameRepo =
    ref.owner.toLowerCase() === repo.owner.toLowerCase() && ref.name.toLowerCase() === repo.name.toLowerCase();
  if (sameRepo) {
    // Same lookbehind as intent/helpers.ts parseReferences.
    for (const m of body.matchAll(/(?<![\w/&#])#(\d+)\b/g)) {
      if (Number(m[1]) === ref.number) {
        found.push(m.index ?? 0);
        break;
      }
    }
  }
  return found.length ? Math.min(...found) : -1;
}

export interface MissingInput {
  intent: Intent | null;
  blast: BriefBlastFact | null;
  /** Count of resolved, non-skipped spec documents. */
  specsCount: number;
  linkedIssue: BriefLinkedIssue | null;
  description: string | null;
}

/** Missing fact sources, in MISSING_ORDER (AC-35..AC-38). */
export function missingSources(i: MissingInput): BriefMissingSource[] {
  const missing: Record<BriefMissingSource, boolean> = {
    intent: !i.intent,
    blast: !i.blast,
    specs: i.specsCount === 0,
    linked_issue: !i.linkedIssue,
    description: !i.description || i.description.trim() === '',
  };
  return MISSING_ORDER.filter((k) => missing[k]);
}

/** Paths the model may reference (AC-40); keys are normalized with `normalizeBriefPath`. */
export function buildGroundingIndex(
  files: readonly BriefFileFact[],
  blast: BlastRadiusResponse | null | undefined,
): GroundingIndex {
  const changed = new Map<string, FileHunks>();
  for (const f of files) changed.set(normalizeBriefPath(f.path), f.hunks);
  const blastFiles = new Set<string>();
  if (blast) {
    for (const s of blast.changed_symbols) blastFiles.add(normalizeBriefPath(s.file));
    for (const d of blast.downstream) for (const c of d.callers) blastFiles.add(normalizeBriefPath(c.file));
  }
  return { changed, blastFiles };
}
