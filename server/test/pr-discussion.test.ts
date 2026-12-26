import { describe, it, expect } from 'vitest';
import type { RawDiscussion, RawDiscussionText, RawThread } from '@devdigest/shared';
import { PrDiscussion } from '@devdigest/shared/contracts/pr-discussion.js';
import { buildDiscussion, threadStatus } from '../src/modules/external-findings/discussion.js';
import { readDiscussion } from '../src/adapters/github/discussion.js';

const AUTHOR = 'dev-one';
let seq = 0;
const text = (author: string, over: Partial<RawDiscussionText> = {}): RawDiscussionText => ({
  id: `c${++seq}`,
  author,
  is_person: true,
  body: `text by ${author}`,
  created_at: '2026-12-20T10:00:00Z',
  html_url: 'https://github.com/acme/r/pull/1#x',
  ...over,
});
const thread = (authors: string[], over: Partial<RawThread> = {}): RawThread => ({
  id: `t${++seq}`,
  is_resolved: false,
  is_outdated: false,
  on_removed_line: false,
  resolved_by: null,
  path: 'src/a.ts',
  line: 3,
  comments: authors.map((a) => ({ ...text(a), is_draft: false })),
  missing: 0,
  ...over,
});
const raw = (over: Partial<RawDiscussion> = {}): RawDiscussion => ({
  state: 'open', head_sha: 'sha1', author: AUTHOR, threads: [], reviews: [], notes: [], missing: 0, ...over,
});
const build = (r: RawDiscussion) => buildDiscussion(r, '2026-12-26T00:00:00Z');

describe('threadStatus', () => {
  it.each([
    // expected: open threads always stay visible, whoever wrote last
    [['rev'], false, null, 'open_unanswered'],
    [['rev', AUTHOR], false, null, 'open_answered'],
    [['rev', AUTHOR, 'rev'], false, null, 'open_unanswered'],
    // expected: "resolved" alone is not enough when the author closed it without the last word
    [['rev'], true, AUTHOR, 'closed_unclear'],
    [['rev', AUTHOR, 'rev'], true, AUTHOR, 'closed_unclear'],
    [['rev', 'rev-two'], true, AUTHOR, 'closed_unclear'],
    [['rev'], true, null, 'closed_unclear'],
    // expected: a reviewer's or teammate's close can come before a late comment, so it stays visible
    [['rev', AUTHOR, 'rev'], true, 'rev', 'closed_unclear'],
    [['rev'], true, 'rev-two', 'closed_unclear'],
    // expected: closed with an answer, or the reviewer closed the own comment
    [['rev', AUTHOR], true, AUTHOR, 'closed'],
    [['rev'], true, 'rev', 'closed'],
    [['rev', 'Dev-One'], true, 'DEV-ONE', 'closed'],
  ] as const)('%j resolved=%s by=%s -> %s', (authors, is_resolved, resolved_by, want) => {
    expect(threadStatus(thread([...authors], { is_resolved, resolved_by }), AUTHOR)).toBe(want);
  });
});

describe('threadStatus in doubt', () => {
  const resolved = { is_resolved: true, resolved_by: AUTHOR };
  it('never folds a thread with unread replies, an unsent answer or a deleted account', () => {
    // expected: the unread replies may say "not fixed"
    expect(threadStatus(thread(['rev', AUTHOR], { ...resolved, missing: 1 }), AUTHOR)).toBe('closed_unclear');
    const draft = thread(['rev', AUTHOR], resolved);
    draft.comments[1]!.is_draft = true;
    // expected: the reviewer never saw the draft answer
    expect(threadStatus(draft, AUTHOR)).toBe('closed_unclear');
    // expected: another deleted account is not the deleted author
    expect(threadStatus(thread(['rev', 'ghost'], resolved), 'ghost')).toBe('closed_unclear');
  });
});

describe('buildDiscussion', () => {
  it('shows every text exactly once and only leaves out reviews with an empty body', () => {
    const r = raw({
      threads: [thread(['rev', AUTHOR]), thread(['some-bot'], { is_resolved: true })],
      reviews: [
        { ...text('rev', { id: 'r-empty', body: '  ' }), state: 'COMMENTED' },
        { ...text('rev', { id: 'r-full' }), state: 'APPROVED' },
      ],
      notes: [{ ...text(AUTHOR, { id: 'general' }), kind: 'conversation' }],
    });
    const d = build(r);
    const shown = [...d.threads.flatMap((t) => t.comments), ...d.notes].map((c) => c.id).sort();
    const given = [...r.threads.flatMap((t) => t.comments), ...r.reviews, ...r.notes].map((c) => c.id);
    // expected: same ids, no duplicates, minus the empty review
    expect(shown).toEqual(given.filter((id) => id !== 'r-empty').sort());
    expect(d).toMatchObject({ complete: true, loaded: 5, expected: 5 });
    // expected: the route contract accepts it
    expect(PrDiscussion.parse(d)).toEqual(d);
  });

  it('keeps a long text whole', () => {
    const body = 'x'.repeat(20_000);
    // expected: no cut, unlike the findings import
    expect(build(raw({ notes: [{ ...text('rev', { body }), kind: 'commit' }] })).notes[0]!.body).toHaveLength(20_000);
  });

  it('reports a gap instead of "all loaded"', () => {
    const d = build(raw({ notes: [{ ...text('rev'), kind: 'conversation' }], missing: 2 }));
    // expected: 1 of 3, not complete
    expect(d).toMatchObject({ complete: false, loaded: 1, expected: 3 });
  });

  it('uses the latest decision of each reviewer', () => {
    const review = (author: string, state: string, at: string) => ({ ...text(author, { created_at: at }), state });
    const d = build(raw({
      reviews: [
        review('b', 'CHANGES_REQUESTED', '2026-12-20T12:00:00Z'),
        review('a', 'APPROVED', '2026-12-20T12:00:00Z'),
        review('a', 'CHANGES_REQUESTED', '2026-12-20T10:00:00Z'),
        review('b', 'COMMENTED', '2026-12-20T13:00:00Z'),
        review('c', 'CHANGES_REQUESTED', '2026-12-20T10:00:00Z'),
        review('c', 'DISMISSED', '2026-12-20T11:00:00Z'),
        review('ghost', 'CHANGES_REQUESTED', '2026-12-20T10:00:00Z'),
        review('ghost', 'APPROVED', '2026-12-20T11:00:00Z'),
      ],
    }));
    // expected: a later plain comment does not lift "changes requested"; a dismissal does; two deleted accounts stay apart
    expect(d.changes_requested_by).toEqual(['ghost', 'b']);
    expect(d.approved_by).toEqual(['a', 'ghost']);
  });
});

describe('readDiscussion', () => {
  const repo = { owner: 'acme', name: 'r' };
  const author = { login: AUTHOR, __typename: 'User' };
  const node = (id: string) => ({ id, url: 'u', body: id, createdAt: '2026-12-20T10:00:00Z', author });
  const gqlThread = (id: string, total = 1) => ({
    id, isResolved: true, isOutdated: false, diffSide: 'LEFT', path: 'a.ts', line: null, originalLine: 7, resolvedBy: { login: 'rev' },
    comments: { totalCount: total, nodes: [node(`${id}-c`)] },
  });
  const page = (nodes: unknown[], totalCount: number, endCursor: string | null = null) =>
    ({ totalCount, nodes, pageInfo: { hasNextPage: endCursor != null, endCursor } });
  const pull = (over: object) => ({
    repository: { pullRequest: { author, reviewThreads: page([], 0), reviews: page([], 0), comments: page([], 0), timelineItems: page([], 0), ...over } },
  });

  it('follows the next page of one list without reading the finished ones again', async () => {
    const calls: Record<string, unknown>[] = [];
    const r = await readDiscussion(async (_q, vars) => {
      calls.push(vars);
      return calls.length === 1
        ? pull({ reviewThreads: page([gqlThread('t1')], 2, 'next'), comments: page([node('n1')], 1) })
        : { repository: { pullRequest: { author, reviewThreads: page([gqlThread('t2')], 2) } } };
    }, repo, 1);
    // expected: both threads and the comment, nothing missing
    expect(r.threads.map((t) => [t.id, t.line])).toEqual([['t1', 7], ['t2', 7]]);
    expect(r.notes).toHaveLength(1);
    expect(r.missing).toBe(0);
    // expected: page two asks only for threads, from the cursor
    expect(calls[1]).toMatchObject({ threads: 'next', withThreads: true, withReviews: false, withComments: false, withEvents: false });
  });

  it('reads commit comments and dismissed reviews from the timeline', async () => {
    const r = await readDiscussion(async () => pull({
      timelineItems: page([
        { __typename: 'PullRequestCommitCommentThread', id: 'e1', path: 'a.ts', comments: { totalCount: 2, nodes: [node('cc')] } },
        { __typename: 'ReviewDismissedEvent', id: 'e2', url: 'u', createdAt: '2026-12-20T10:00:00Z', dismissalMessage: 'too old', previousReviewState: 'CHANGES_REQUESTED', actor: author, review: { author: { login: 'rev' } } },
      ], 3),
    }), repo, 1);
    // expected: both are shown with their context
    expect(r.notes.map((n) => [n.kind, n.body])).toEqual([['commit', 'a.ts\ncc'], ['dismissal', 'Dismissed the review of rev (was CHANGES_REQUESTED). too old']]);
    // expected: one unread commit comment and one unread event
    expect(r.missing).toBe(2);
  });

  it('counts replies, null nodes and unread pages as missing', async () => {
    const replies = await readDiscussion(async () => pull({ reviewThreads: page([gqlThread('t1', 130)], 1) }), repo, 1);
    // expected: 129 replies GitHub counted but did not send
    expect([replies.missing, replies.threads[0]!.missing]).toEqual([129, 129]);
    const nulls = await readDiscussion(async () => pull({ reviews: page([null], 1) }), repo, 1);
    // expected: a review we may not read is a gap, not silence
    expect(nulls.missing).toBe(1);
    let n = 0;
    const endless = await readDiscussion(async () => pull({ comments: page([node(`n${++n}`)], 50, `cur${n}`) }), repo, 1);
    // expected: the page limit stops the loop and the rest is reported
    expect([endless.notes.length, endless.missing]).toEqual([10, 40]);
  });

  it('keeps the largest total when a later page reports only what is left', async () => {
    const event = (id: string) => ({ __typename: 'PullRequestCommitCommentThread', id, path: null, comments: { totalCount: 1, nodes: [node(id)] } });
    let n = 0;
    const r = await readDiscussion(async () =>
      ++n === 1 ? pull({ timelineItems: page([event('e1'), null], 3, 'next') }) : pull({ timelineItems: page([event('e3')], 1) }), repo, 1);
    // expected: the unreadable event of page one is still a gap
    expect([r.notes.length, r.missing]).toEqual([2, 1]);
  });

  it.each([['OPEN', 'open'], ['CLOSED', 'closed'], ['MERGED', 'merged']])('maps PR state %s to %s', async (state, want) => {
    // expected: only GitHub's own state decides if the PR is over
    expect((await readDiscussion(async () => pull({ state }), repo, 1)).state).toBe(want);
  });

  it('fails when the pull request is not there', async () => {
    // expected: an error, never an empty "all fine" discussion
    await expect(readDiscussion(async () => ({ repository: { pullRequest: null } }), repo, 1)).rejects.toThrow('no pull request');
  });
});
