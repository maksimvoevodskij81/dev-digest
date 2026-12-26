import { describe, it, expect } from 'vitest';
import type { RawDiscussion, RawDiscussionText, RawThread } from '@devdigest/shared';
import { DEFAULT_EXTERNAL_REVIEW_SOURCES } from '@devdigest/shared/contracts/external-findings.js';
import { PrDiscussion } from '@devdigest/shared/contracts/pr-discussion.js';
import { buildDiscussion, discussionSource, threadStatus } from '../src/modules/external-findings/discussion.js';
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
  resolved_by: null,
  path: 'src/a.ts',
  line: 3,
  comments: authors.map((a) => text(a)),
  ...over,
});
const raw = (over: Partial<RawDiscussion> = {}): RawDiscussion => ({
  head_sha: 'sha1', author: AUTHOR, threads: [], reviews: [], comments: [], missing: 0, ...over,
});
const build = (r: RawDiscussion) => buildDiscussion(r, DEFAULT_EXTERNAL_REVIEW_SOURCES, '2026-12-26T00:00:00Z');

describe('threadStatus', () => {
  it.each([
    // expected: open threads always stay visible, whoever wrote last
    [['rev'], false, null, 'open_unanswered'],
    [['rev', AUTHOR], false, null, 'open_answered'],
    [['rev', AUTHOR, 'rev'], false, null, 'open_unanswered'],
    // expected: "resolved" alone is not enough when the author closed it without the last word
    [['rev'], true, AUTHOR, 'closed_unanswered'],
    [['rev', AUTHOR, 'rev'], true, AUTHOR, 'closed_unanswered'],
    [['rev', 'rev-two'], true, AUTHOR, 'closed_unanswered'],
    [['rev'], true, null, 'closed_unanswered'],
    // expected: closed with an answer, or closed by the reviewer
    [['rev', AUTHOR], true, AUTHOR, 'closed'],
    [['rev'], true, 'rev', 'closed'],
    [['rev', 'Dev-One'], true, 'DEV-ONE', 'closed'],
  ] as const)('%j resolved=%s by=%s -> %s', (authors, is_resolved, resolved_by, want) => {
    expect(threadStatus(thread([...authors], { is_resolved, resolved_by }), AUTHOR)).toBe(want);
  });
});

describe('discussionSource', () => {
  it('labels people, known bots under both GitHub names, and keeps unknown bots', () => {
    const of = (author: string, is_person: boolean) => discussionSource({ author, is_person }, DEFAULT_EXTERNAL_REVIEW_SOURCES);
    // expected: GraphQL names map to the same labels as the import uses; nobody is dropped
    expect(of('copilot-pull-request-reviewer', false)).toBe('copilot');
    expect(of('aikido-pr-checks', false)).toBe('aikido');
    expect(of('colleague', true)).toBe('human');
    expect(of('new-bot', false)).toBe('new-bot');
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
      comments: [text(AUTHOR, { id: 'general' })],
    });
    const d = build(r);
    const shown = [...d.threads.flatMap((t) => t.comments), ...d.notes].map((c) => c.id).sort();
    const given = [...r.threads.flatMap((t) => t.comments), ...r.reviews, ...r.comments].map((c) => c.id);
    // expected: same ids, no duplicates, minus the empty review
    expect(shown).toEqual(given.filter((id) => id !== 'r-empty').sort());
    expect(d).toMatchObject({ complete: true, loaded: 5, expected: 5 });
    // expected: the route contract accepts it
    expect(PrDiscussion.parse(d)).toEqual(d);
  });

  it('keeps a long text whole', () => {
    const body = 'x'.repeat(20_000);
    // expected: no cut, unlike the findings import
    expect(build(raw({ comments: [text('rev', { body })] })).notes[0]!.body).toHaveLength(20_000);
  });

  it('reports a gap instead of "all loaded"', () => {
    const d = build(raw({ comments: [text('rev')], missing: 2 }));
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
      ],
    }));
    // expected: a later plain comment does not lift "changes requested"; a dismissal does
    expect(d.changes_requested_by).toEqual(['b']);
    expect(d.approved_by).toEqual(['a']);
  });
});

describe('readDiscussion', () => {
  const repo = { owner: 'acme', name: 'r' };
  const author = { login: AUTHOR, __typename: 'User' };
  const node = (id: string) => ({ id, url: 'u', body: id, createdAt: '2026-12-20T10:00:00Z', author });
  const gqlThread = (id: string, total = 1) => ({
    id, isResolved: true, isOutdated: false, path: 'a.ts', line: null, originalLine: 7, resolvedBy: { login: 'rev' },
    comments: { totalCount: total, nodes: [node(`${id}-c`)] },
  });
  const page = (nodes: unknown[], totalCount: number, endCursor: string | null = null) =>
    ({ totalCount, nodes, pageInfo: { hasNextPage: endCursor != null, endCursor } });
  const pull = (over: object) => ({
    repository: { pullRequest: { headRefOid: 'sha1', author, reviewThreads: page([], 0), reviews: page([], 0), comments: page([], 0), ...over } },
  });

  it('follows the next page of one list without reading the finished ones again', async () => {
    const calls: Record<string, unknown>[] = [];
    const r = await readDiscussion(async (_q, vars) => {
      calls.push(vars);
      return calls.length === 1
        ? pull({ reviewThreads: page([gqlThread('t1')], 2, 'next'), comments: page([node('n1')], 1) })
        : { repository: { pullRequest: { headRefOid: 'sha1', author, reviewThreads: page([gqlThread('t2')], 2) } } };
    }, repo, 1);
    // expected: both threads and the comment, nothing missing
    expect(r.threads.map((t) => [t.id, t.line])).toEqual([['t1', 7], ['t2', 7]]);
    expect(r.comments).toHaveLength(1);
    expect(r.missing).toBe(0);
    // expected: page two asks only for threads, from the cursor
    expect(calls[1]).toMatchObject({ threads: 'next', withThreads: true, withReviews: false, withComments: false });
  });

  it('counts replies, null nodes and unread pages as missing', async () => {
    const replies = await readDiscussion(async () => pull({ reviewThreads: page([gqlThread('t1', 130)], 1) }), repo, 1);
    // expected: 129 replies GitHub counted but did not send
    expect(replies.missing).toBe(129);
    const nulls = await readDiscussion(async () => pull({ reviews: page([null], 1) }), repo, 1);
    // expected: a review we may not read is a gap, not silence
    expect(nulls.missing).toBe(1);
    let n = 0;
    const endless = await readDiscussion(async () => pull({ comments: page([node(`n${++n}`)], 50, `cur${n}`) }), repo, 1);
    // expected: the page limit stops the loop and the rest is reported
    expect([endless.comments.length, endless.missing]).toEqual([10, 40]);
  });

  it('fails when the pull request is not there', async () => {
    // expected: an error, never an empty "all fine" discussion
    await expect(readDiscussion(async () => ({ repository: { pullRequest: null } }), repo, 1)).rejects.toThrow('no pull request');
  });
});
