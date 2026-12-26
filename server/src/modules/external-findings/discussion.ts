import type { RawDiscussion, RawDiscussionText, RawThread } from '@devdigest/shared';
import type { ExternalReviewSource } from '@devdigest/shared/contracts/external-findings.js';
import type { DiscussionComment, DiscussionThreadStatus, PrDiscussion } from '@devdigest/shared/contracts/pr-discussion.js';
import { HUMAN_SOURCE } from './constants.js';

/** Pure rules of the discussion view: no DB, no GitHub, no clock, no model. */

const lower = (s: string) => s.toLowerCase();
/** GraphQL gives `aikido-pr-checks`, REST gives `aikido-pr-checks[bot]`. */
const plainLogin = (s: string) => lower(s).replace(/\[bot\]$/, '');

/** Mapped login -> its label, person -> `human`, any other bot -> its own login (never dropped). */
export function discussionSource(c: Pick<RawDiscussionText, 'author' | 'is_person'>, sources: ExternalReviewSource[]): string {
  const login = plainLogin(c.author);
  const mapped = sources.find((s) => plainLogin(s.login) === login);
  if (mapped) return mapped.source;
  if (c.is_person) return HUMAN_SOURCE;
  // GraphQL names the Copilot reviewer differently from REST ("Copilot").
  return login === 'copilot-pull-request-reviewer' ? 'copilot' : login;
}

/**
 * A thread leaves the "look at this" list only when it is resolved on GitHub AND either the PR
 * author wrote last or somebody else resolved it. In doubt it stays in the list.
 */
export function threadStatus(t: RawThread, prAuthor: string): DiscussionThreadStatus {
  const last = t.comments.at(-1);
  const answered = last != null && lower(last.author) === lower(prAuthor);
  if (!t.is_resolved) return answered ? 'open_answered' : 'open_unanswered';
  const closedByOther = t.resolved_by != null && lower(t.resolved_by) !== lower(prAuthor);
  return answered || closedByOther ? 'closed' : 'closed_unanswered';
}

const DECISIONS = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);

/** Reviewers by their latest decision; plain comments do not change a decision. */
function decisions(raw: RawDiscussion): Map<string, string> {
  const latest = new Map<string, string>();
  const byTime = [...raw.reviews].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  for (const r of byTime) if (DECISIONS.has(r.state)) latest.set(r.author, r.state);
  return latest;
}

export function buildDiscussion(raw: RawDiscussion, sources: ExternalReviewSource[], fetchedAt: string): PrDiscussion {
  const comment = (c: RawDiscussionText): DiscussionComment => ({
    id: c.id,
    author: c.author,
    source: discussionSource(c, sources),
    body: c.body,
    created_at: c.created_at,
    html_url: c.html_url,
  });
  const threads = raw.threads.map((t) => ({
    id: t.id,
    status: threadStatus(t, raw.author),
    path: t.path,
    line: t.line,
    is_outdated: t.is_outdated,
    resolved_by: t.resolved_by,
    comments: t.comments.map(comment),
  }));
  // A review with an empty body only carries inline comments, and those are in the threads.
  const notes = [
    ...raw.reviews.filter((r) => r.body.trim() !== '').map((r) => ({ ...comment(r), kind: 'review' as const, review_state: r.state })),
    ...raw.comments.map((c) => ({ ...comment(c), kind: 'conversation' as const, review_state: null })),
  ].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  const latest = decisions(raw);
  const withState = (state: string) => [...latest].filter(([, s]) => s === state).map(([author]) => author);
  const loaded = threads.reduce((n, t) => n + t.comments.length, 0) + notes.length;
  return {
    fetched_at: fetchedAt,
    head_sha: raw.head_sha,
    complete: raw.missing === 0,
    loaded,
    expected: loaded + raw.missing,
    changes_requested_by: withState('CHANGES_REQUESTED'),
    approved_by: withState('APPROVED'),
    threads,
    notes,
  };
}
