import { createHash } from 'node:crypto';
import type { RawDiscussion, RawDiscussionText, RawThread } from '@devdigest/shared';
import type { DiscussionComment, DiscussionThreadStatus, PrDiscussion } from '@devdigest/shared/contracts/pr-discussion.js';

/** Pure rules of the discussion view: no DB, no GitHub, no clock, no model. */

/** GitHub shows every deleted account as `ghost`, so two ghosts are not the same person. */
const GHOST = 'ghost';
const same = (a: string | null, b: string) => a != null && a !== GHOST && a.toLowerCase() === b.toLowerCase();

/**
 * A thread leaves the "look at this" list only when it is resolved, fully read, and either the
 * PR author wrote last or a reviewer closed the own unanswered comment. In doubt it stays:
 * GitHub gives no resolve time, so a late "still broken" looks the same as an early comment.
 */
export function threadStatus(t: RawThread, prAuthor: string): DiscussionThreadStatus {
  const sent = t.comments.filter((c) => !c.is_draft);
  const answered = t.missing === 0 && same(sent.at(-1)?.author ?? null, prAuthor);
  if (!t.is_resolved) return answered ? 'open_answered' : 'open_unanswered';
  const closedOwn = t.missing === 0 && sent.length === 1 && same(t.resolved_by, sent[0]!.author);
  return answered || closedOwn ? 'closed' : 'closed_unclear';
}

const DECISIONS = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);

/** Reviewers by their latest decision; plain comments do not change a decision. */
function latestDecisions(raw: RawDiscussion): { author: string; state: string }[] {
  const latest = new Map<string, { author: string; state: string }>();
  const byTime = [...raw.reviews].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  for (const { id, author, state } of byTime) {
    if (DECISIONS.has(state)) latest.set(author === GHOST ? id : author, { author, state });
  }
  return [...latest.values()];
}

export function buildDiscussion(raw: RawDiscussion, fetchedAt: string): PrDiscussion {
  const comment = (c: RawDiscussionText, is_draft = false): DiscussionComment => ({
    id: c.id,
    author: c.author,
    is_person: c.is_person,
    is_draft,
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
    on_removed_line: t.on_removed_line,
    resolved_by: t.resolved_by,
    comments: t.comments.map((c) => comment(c, c.is_draft)),
  }));
  // A review with an empty body only carries inline comments, and those are in the threads.
  const notes = [
    ...raw.reviews.filter((r) => r.body.trim() !== '').map((r) => ({ ...comment(r, r.state === 'PENDING'), kind: 'review' as const, review_state: r.state })),
    ...raw.notes.map((c) => ({ ...comment(c), kind: c.kind, review_state: null })),
  ].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  const latest = latestDecisions(raw);
  const withState = (state: string) => latest.filter((d) => d.state === state).map((d) => d.author);
  const loaded = threads.reduce((n, t) => n + t.comments.length, 0) + notes.length;
  return {
    fetched_at: fetchedAt,
    fingerprint: createHash('sha256').update(JSON.stringify([raw.head_sha, raw.state, threads, notes])).digest('hex'),
    pr_state: raw.state,
    complete: raw.missing === 0,
    loaded,
    expected: loaded + raw.missing,
    changes_requested_by: withState('CHANGES_REQUESTED'),
    approved_by: withState('APPROVED'),
    threads,
    notes,
  };
}
