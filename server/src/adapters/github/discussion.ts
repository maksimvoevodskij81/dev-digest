import type { RawDiscussion, RawDiscussionText, RawNote, RawReview, RawThread } from '@devdigest/shared';

/** Runs one GraphQL request. */
export type GraphqlRunner = (query: string, vars: Record<string, unknown>) => Promise<unknown>;

/** Pages of 100 items read per list. More than this is reported as incomplete, never hidden. */
const MAX_PAGES = 10;

const AUTHOR = 'author { login __typename }';
const PAGE = 'totalCount pageInfo { hasNextPage endCursor }';
const QUERY = `query($owner: String!, $name: String!, $number: Int!,
  $threads: String, $reviews: String, $comments: String, $events: String,
  $withThreads: Boolean!, $withReviews: Boolean!, $withComments: Boolean!, $withEvents: Boolean!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    state headRefOid ${AUTHOR}
    reviewThreads(first: 100, after: $threads) @include(if: $withThreads) { ${PAGE} nodes {
      id isResolved isOutdated diffSide path line originalLine resolvedBy { login }
      comments(first: 100) { totalCount nodes { id url body createdAt state ${AUTHOR} } } } }
    reviews(first: 100, after: $reviews) @include(if: $withReviews) { ${PAGE} nodes {
      id url body state submittedAt ${AUTHOR} } }
    comments(first: 100, after: $comments) @include(if: $withComments) { ${PAGE} nodes {
      id url body createdAt ${AUTHOR} } }
    timelineItems(first: 100, after: $events, itemTypes: [PULL_REQUEST_COMMIT_COMMENT_THREAD, REVIEW_DISMISSED_EVENT])
      @include(if: $withEvents) { totalCount: filteredCount pageInfo { hasNextPage endCursor } nodes {
        ... on PullRequestCommitCommentThread { __typename id path
          comments(first: 100) { totalCount nodes { id url body createdAt ${AUTHOR} } } }
        ... on ReviewDismissedEvent { __typename id url createdAt dismissalMessage previousReviewState
          actor { login __typename } review { author { login } } } } }
  } } }`;

interface GqlAuthor { login: string; __typename: string }
interface GqlText { id: string; url: string; body: string; createdAt?: string; submittedAt?: string | null; state?: string; author: GqlAuthor | null }
interface GqlReview extends GqlText { state: string }
interface GqlThread {
  id: string;
  isResolved: boolean;
  isOutdated: boolean;
  diffSide: 'LEFT' | 'RIGHT';
  path: string;
  line: number | null;
  originalLine: number | null;
  resolvedBy: { login: string } | null;
  comments: { totalCount: number; nodes: (GqlText | null)[] };
}
/** Comments made on a commit page and dismissed reviews live only in the PR timeline. */
type GqlEvent =
  | { __typename: 'PullRequestCommitCommentThread'; id: string; path: string | null; comments: { totalCount: number; nodes: (GqlText | null)[] } }
  | {
      __typename: 'ReviewDismissedEvent'; id: string; url: string; createdAt: string; dismissalMessage: string | null; previousReviewState: string;
      actor: GqlAuthor | null; review: { author: { login: string } | null } | null;
    };
interface Page<T> { totalCount: number; pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: (T | null)[] }
interface GqlPull {
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  headRefOid: string;
  author: GqlAuthor | null;
  reviewThreads?: Page<GqlThread>;
  reviews?: Page<GqlReview>;
  comments?: Page<GqlText>;
  timelineItems?: Page<GqlEvent>;
}

const text = (c: GqlText): RawDiscussionText => ({
  id: c.id,
  author: c.author?.login ?? 'ghost',
  is_person: c.author?.__typename !== 'Bot',
  body: c.body,
  created_at: c.submittedAt ?? c.createdAt ?? null,
  html_url: c.url,
});

function eventNotes(e: GqlEvent): RawNote[] {
  if (e.__typename === 'PullRequestCommitCommentThread') {
    return e.comments.nodes
      .filter((c) => c != null)
      .map((c) => ({ ...text(c), kind: 'commit', body: e.path ? `${e.path}\n${c.body}` : c.body }));
  }
  const body = [`Dismissed the review of ${e.review?.author?.login ?? 'ghost'} (was ${e.previousReviewState}).`, e.dismissalMessage].filter(Boolean).join(' ');
  return [{ ...text({ id: e.id, url: e.url, body, createdAt: e.createdAt, author: e.actor }), kind: 'dismissal' }];
}

/**
 * Read all threads, reviews and conversation comments of a PR. `missing` counts what GitHub says
 * exists (its own `totalCount`) and we did not get, so a gap can never look like "all loaded".
 */
export async function readDiscussion(
  run: GraphqlRunner,
  repo: { owner: string; name: string },
  number: number,
): Promise<RawDiscussion> {
  const threads = new Map<string, RawThread>();
  const reviews = new Map<string, RawReview>();
  const notes = new Map<string, RawNote>();
  const seen = { comments: new Set<string>(), events: new Set<string>() };
  const total = { threads: 0, reviews: 0, comments: 0, events: 0 };
  let missingReplies = 0;
  let author = '';
  let headSha = '';
  let state: RawDiscussion['state'] = 'open';
  const cursor: Record<keyof typeof total, string | null> = { threads: null, reviews: null, comments: null, events: null };
  const more = { threads: true, reviews: true, comments: true, events: true };

  for (let page = 0; page < MAX_PAGES && Object.values(more).some(Boolean); page++) {
    const data = (await run(QUERY, {
      owner: repo.owner, name: repo.name, number, ...cursor,
      withThreads: more.threads, withReviews: more.reviews, withComments: more.comments, withEvents: more.events,
    })) as { repository: { pullRequest: GqlPull | null } | null };
    const pr = data.repository?.pullRequest;
    if (!pr) throw new Error('GitHub returned no pull request');
    author = pr.author?.login ?? 'ghost';
    headSha = pr.headRefOid;
    state = pr.state === 'MERGED' ? 'merged' : pr.state === 'CLOSED' ? 'closed' : 'open';

    for (const t of pr.reviewThreads?.nodes ?? []) {
      if (!t || threads.has(t.id)) continue;
      const own = t.comments.nodes.filter((c) => c != null).map((c) => ({ ...text(c), is_draft: c.state === 'PENDING' }));
      const missing = Math.max(0, t.comments.totalCount - own.length);
      missingReplies += missing;
      threads.set(t.id, {
        id: t.id,
        is_resolved: t.isResolved,
        is_outdated: t.isOutdated,
        on_removed_line: t.diffSide === 'LEFT',
        resolved_by: t.resolvedBy?.login ?? null,
        path: t.path,
        line: t.line ?? t.originalLine,
        comments: own,
        missing,
      });
    }
    for (const r of pr.reviews?.nodes ?? []) if (r) reviews.set(r.id, { ...text(r), state: r.state });
    for (const c of pr.comments?.nodes ?? []) {
      if (!c) continue;
      seen.comments.add(c.id);
      notes.set(c.id, { ...text(c), kind: 'conversation' });
    }
    for (const e of pr.timelineItems?.nodes ?? []) {
      if (!e || seen.events.has(e.id)) continue;
      seen.events.add(e.id);
      const own = eventNotes(e);
      for (const n of own) notes.set(n.id, n);
      if ('comments' in e) missingReplies += Math.max(0, e.comments.totalCount - own.length);
    }

    const pages = [['threads', pr.reviewThreads], ['reviews', pr.reviews], ['comments', pr.comments], ['events', pr.timelineItems]] as const;
    for (const [key, p] of pages) {
      if (!p) continue;
      // filteredCount may shrink to "what is left" on later pages: keep the largest.
      total[key] = Math.max(total[key], p.totalCount);
      more[key] = p.pageInfo.hasNextPage;
      cursor[key] = p.pageInfo.endCursor;
    }
  }

  const gap = (want: number, got: number) => Math.max(0, want - got);
  return {
    state,
    head_sha: headSha,
    author,
    threads: [...threads.values()],
    reviews: [...reviews.values()],
    notes: [...notes.values()],
    missing:
      gap(total.threads, threads.size) + gap(total.reviews, reviews.size) +
      gap(total.comments, seen.comments.size) + gap(total.events, seen.events.size) + missingReplies,
  };
}

const FILE_QUERY = `query($owner: String!, $name: String!, $expression: String!) {
  repository(owner: $owner, name: $name) { object(expression: $expression) { ... on Blob { text isTruncated } } } }`;

export async function readFileAt(
  run: GraphqlRunner,
  repo: { owner: string; name: string },
  sha: string,
  path: string,
): Promise<string | null> {
  const data = (await run(FILE_QUERY, { owner: repo.owner, name: repo.name, expression: `${sha}:${path}` })) as {
    repository: { object: { text?: string | null; isTruncated?: boolean } | null } | null;
  };
  const blob = data.repository?.object;
  return blob?.text != null && !blob.isTruncated ? blob.text : null;
}
