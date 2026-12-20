import { createHash } from 'node:crypto';
import type { PrReviewComment } from '@devdigest/shared';
import {
  DEFAULT_EXTERNAL_REVIEW_SOURCES,
  type ExternalReviewSource,
} from '@devdigest/shared/contracts/external-findings.js';
import { BODY_MAX, HUMAN_SOURCE, POLL_CLAIM_WINDOW_MS, POLL_MAX_PRS, TITLE_MAX } from './constants.js';

/** Pure rules of the external-comment import: no DB, no GitHub, no clock reads. */

/** Stored source map, or the default one when none is stored (or it was invalid). */
export function resolveSources(stored: ExternalReviewSource[] | null): ExternalReviewSource[] {
  return stored ?? DEFAULT_EXTERNAL_REVIEW_SOURCES;
}

export type SkipReason = 'reply' | 'pr_author' | 'unknown_bot';

export type Classification =
  | { kind: 'import'; source: string; author: string }
  | { kind: 'skip'; reason: SkipReason; author: string };

/** PR author: a login, or login plus GitHub account type when known. */
export type PrAuthor = string | { login: string; user_type?: 'User' | 'Bot' | null };

function authorLogin(a: PrAuthor): string {
  return typeof a === 'string' ? a : a.login;
}

/** A bot-authored PR (e.g. Copilot coding agent): known type, `[bot]` suffix, or a mapped login. */
function isBotAuthor(a: PrAuthor, sources: ExternalReviewSource[]): boolean {
  const login = authorLogin(a).toLowerCase();
  if (typeof a !== 'string' && a.user_type) return a.user_type === 'Bot';
  return login.endsWith('[bot]') || sources.some((s) => s.login.toLowerCase() === login);
}

/**
 * Decide if a comment becomes a finding. Roots only (AC-48). PR-author comments are skipped
 * only when the PR author is a person (ruling AC-55a). Login in the map -> its label; a person
 * (user_type User) -> `human`; anything else is an unknown bot (AC-55).
 */
export function classifyComment(
  comment: Pick<PrReviewComment, 'user' | 'user_type' | 'in_reply_to_id'>,
  prAuthor: PrAuthor,
  sources: ExternalReviewSource[],
): Classification {
  const author = comment.user;
  if (comment.in_reply_to_id != null) return { kind: 'skip', reason: 'reply', author };
  const login = author.toLowerCase();
  if (login === authorLogin(prAuthor).toLowerCase() && !isBotAuthor(prAuthor, sources)) {
    return { kind: 'skip', reason: 'pr_author', author };
  }
  const mapped = sources.find((s) => s.login.toLowerCase() === login);
  if (mapped) return { kind: 'import', source: mapped.source, author };
  if (comment.user_type === 'User') return { kind: 'import', source: HUMAN_SOURCE, author };
  return { kind: 'skip', reason: 'unknown_bot', author };
}

export interface ExternalFindingFields {
  externalId: number;
  file: string;
  startLine: number;
  endLine: number;
  title: string;
  rationale: string;
  bodyCut: boolean;
  /** sha256 of the FULL body (the rationale is cut at BODY_MAX). */
  bodyHash: string;
  outdated: boolean;
  htmlUrl: string;
}

export const hashBody = (body: string): string => createHash('sha256').update(body).digest('hex');

/** Map one GitHub comment to finding fields: title, cut rationale, lines (AC-49, AC-54). */
export function toFindingFields(
  comment: Pick<PrReviewComment, 'id' | 'path' | 'line' | 'original_line' | 'body' | 'html_url' | 'is_outdated'>,
): ExternalFindingFields {
  const body = comment.body ?? '';
  const firstLine = body.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? '';
  const line = comment.line ?? comment.original_line ?? 0;
  const bodyCut = body.length > BODY_MAX;
  return {
    externalId: comment.id,
    file: comment.path,
    startLine: line,
    endLine: line,
    title: firstLine.slice(0, TITLE_MAX),
    rationale: bodyCut ? body.slice(0, BODY_MAX) : body,
    bodyCut,
    bodyHash: hashBody(body),
    outdated: comment.is_outdated,
    htmlUrl: comment.html_url,
  };
}

/** Stored external finding, as far as the plan needs it. */
export interface ExistingExternal {
  id: string;
  externalId: number;
  title: string;
  rationale: string;
  file: string;
  startLine: number;
  endLine: number;
  htmlUrl: string | null;
  edited: boolean;
  outdated: boolean;
  deletedOnGithub: boolean;
  bodyCut: boolean;
  /** null for rows imported before the hash existed. */
  bodyHash?: string | null;
}

export interface ExternalUpdate {
  id: string;
  externalId: number;
  /** Only the columns that change; accept/dismiss decisions are never in a patch. */
  patch: Partial<
    Pick<
      ExternalFindingFields,
      'title' | 'rationale' | 'file' | 'startLine' | 'endLine' | 'htmlUrl' | 'outdated' | 'bodyCut' | 'bodyHash'
    > & { edited: boolean; deletedOnGithub: boolean }
  >;
}

export interface ImportPlan {
  inserts: ExternalFindingFields[];
  updates: ExternalUpdate[];
  /** Existing findings to mark `deleted_on_github` (only after a full fetch, AC-52). */
  flagDeleted: string[];
  unchanged: number;
  counts: { imported: number; updated: number; unchanged: number; flagged_deleted: number };
}

/**
 * Compare stored findings with the fetched comments (AC-50..AC-52, AC-54, NF-11).
 * Body change -> `edited` (sticky). Deleted flag only on a full fetch; cleared when the comment is back.
 */
export function planImport(
  existing: ExistingExternal[],
  incoming: ExternalFindingFields[],
  fullFetch: boolean,
  /** Ids of ALL fetched comments, also skipped ones; defaults to the ids of `incoming`. */
  fetchedIds?: Iterable<number>,
): ImportPlan {
  const byId = new Map(existing.map((e) => [e.externalId, e]));
  const seen = new Set<number>();
  const present = new Set<number>(fetchedIds ?? incoming.map((i) => i.externalId));
  const inserts: ExternalFindingFields[] = [];
  const updates: ExternalUpdate[] = [];
  let unchanged = 0;
  let backfillOnly = 0;

  for (const inc of incoming) {
    if (seen.has(inc.externalId)) continue;
    seen.add(inc.externalId);
    const cur = byId.get(inc.externalId);
    if (!cur) {
      inserts.push(inc);
      continue;
    }
    const patch: ExternalUpdate['patch'] = {};
    // Compare full bodies by hash; rows from before the hash existed fall back to the stored text.
    const bodyChanged = cur.bodyHash != null ? cur.bodyHash !== inc.bodyHash : cur.rationale !== inc.rationale;
    if (bodyChanged) {
      patch.rationale = inc.rationale;
      patch.title = inc.title;
      patch.bodyCut = inc.bodyCut;
      patch.bodyHash = inc.bodyHash;
      patch.edited = true;
    } else if (cur.bodyHash == null) {
      patch.bodyHash = inc.bodyHash; // backfill, not an edit
      if (cur.title !== inc.title) patch.title = inc.title;
    } else if (cur.title !== inc.title) patch.title = inc.title;
    if (cur.file !== inc.file) patch.file = inc.file;
    if (cur.startLine !== inc.startLine) patch.startLine = inc.startLine;
    if (cur.endLine !== inc.endLine) patch.endLine = inc.endLine;
    if (cur.htmlUrl !== inc.htmlUrl) patch.htmlUrl = inc.htmlUrl;
    if (cur.outdated !== inc.outdated) patch.outdated = inc.outdated;
    if (cur.bodyCut !== inc.bodyCut) patch.bodyCut = inc.bodyCut;
    if (cur.deletedOnGithub) patch.deletedOnGithub = false;
    const keys = Object.keys(patch);
    if (keys.length === 1 && keys[0] === 'bodyHash') {
      // Hash backfill only: written, but nothing the owner sees changed.
      updates.push({ id: cur.id, externalId: cur.externalId, patch });
      unchanged += 1;
      backfillOnly += 1;
    } else if (keys.length > 0) updates.push({ id: cur.id, externalId: cur.externalId, patch });
    else unchanged += 1;
  }

  const flagDeleted = fullFetch
    ? existing.filter((e) => !present.has(e.externalId) && !e.deletedOnGithub).map((e) => e.id)
    : [];

  return {
    inserts,
    updates,
    flagDeleted,
    unchanged,
    counts: {
      imported: inserts.length,
      updated: updates.length - backfillOnly,
      unchanged,
      flagged_deleted: flagDeleted.length,
    },
  };
}

export interface PollPr {
  id: string;
  status: string;
  updated_at?: string | null;
}

export interface PollState {
  last_attempt_at: string | null;
  last_success_at: string | null;
}

const isClosed = (status: string) => status === 'closed' || status === 'merged';

/**
 * Pick PRs to import during a poll (AC-46a): open PRs, or closed/merged PRs never imported or
 * updated after their last success. Never-imported first, then oldest last import; capped.
 * PRs claimed in the last POLL_CLAIM_WINDOW_MS without a later success are skipped (double polls).
 */
export function selectPrsForPoll(
  prs: PollPr[],
  states: Map<string, PollState> | Record<string, PollState>,
  now: Date,
  max: number = POLL_MAX_PRS,
): PollPr[] {
  const get = (id: string): PollState | undefined => (states instanceof Map ? states.get(id) : states[id]);
  const ms = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

  const eligible = prs.filter((pr) => {
    // A recent claim without a success since: another poll is (or was just) reading this PR.
    const s = get(pr.id);
    const attempt = ms(s?.last_attempt_at);
    if (Number.isFinite(attempt) && now.getTime() - attempt < POLL_CLAIM_WINDOW_MS) {
      const success = ms(s?.last_success_at);
      if (!Number.isFinite(success) || attempt > success) return false;
    }
    if (!isClosed(pr.status)) return true;
    const success = get(pr.id)?.last_success_at;
    if (!success) return true;
    const updated = ms(pr.updated_at);
    return Number.isFinite(updated) && updated > ms(success);
  });

  const lastImport = (pr: PollPr): number => {
    const s = get(pr.id);
    const t = ms(s?.last_attempt_at ?? s?.last_success_at);
    return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
  };
  return eligible
    .map((pr, i) => ({ pr, i, t: lastImport(pr) }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : a.t < b.t ? -1 : 1))
    .slice(0, max)
    .map((x) => x.pr);
}

/** Count skipped comments per author, for the import result (AC-55). Sorted by count, then name. */
export function tallySkips(skips: { reason: SkipReason; author: string }[]): { author: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const s of skips) {
    if (s.reason !== 'unknown_bot') continue;
    counts.set(s.author, (counts.get(s.author) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([author, count]) => ({ author, count }))
    .sort((a, b) => b.count - a.count || a.author.localeCompare(b.author));
}

/** GitHub rate limit: 429, or 403 with an exhausted quota / "rate limit" text. */
export function isRateLimitError(err: unknown): boolean {
  const e = err as { status?: number; response?: { status?: number; headers?: Record<string, string | undefined> }; message?: string } | null;
  const status = e?.status ?? e?.response?.status;
  if (status === 429) return true;
  if (status !== 403) return false;
  return e?.response?.headers?.['x-ratelimit-remaining'] === '0' || /rate limit/i.test(e?.message ?? '');
}
