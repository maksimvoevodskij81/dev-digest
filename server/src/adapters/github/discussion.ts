import type { RawDiscussion, RawDiscussionText, RawReview, RawThread } from '@devdigest/shared';

/** Runs one GraphQL request. */
export type GraphqlRunner = (query: string, vars: Record<string, unknown>) => Promise<unknown>;

/** Pages of 100 items read per list. More than this is reported as incomplete, never hidden. */
const MAX_PAGES = 10;

const AUTHOR = 'author { login __typename }';
const PAGE = 'totalCount pageInfo { hasNextPage endCursor }';
const QUERY = `query($owner: String!, $name: String!, $number: Int!,
  $threads: String, $reviews: String, $comments: String,
  $withThreads: Boolean!, $withReviews: Boolean!, $withComments: Boolean!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    headRefOid ${AUTHOR}
    reviewThreads(first: 100, after: $threads) @include(if: $withThreads) { ${PAGE} nodes {
      id isResolved isOutdated path line originalLine resolvedBy { login }
      comments(first: 100) { totalCount nodes { id url body createdAt ${AUTHOR} } } } }
    reviews(first: 100, after: $reviews) @include(if: $withReviews) { ${PAGE} nodes {
      id url body state submittedAt ${AUTHOR} } }
    comments(first: 100, after: $comments) @include(if: $withComments) { ${PAGE} nodes {
      id url body createdAt ${AUTHOR} } }
  } } }`;

interface GqlAuthor { login: string; __typename: string }
interface GqlText { id: string; url: string; body: string; createdAt?: string; submittedAt?: string | null; author: GqlAuthor | null }
interface GqlReview extends GqlText { state: string }
interface GqlThread {
  id: string;
  isResolved: boolean;
  isOutdated: boolean;
  path: string;
  line: number | null;
  originalLine: number | null;
  resolvedBy: { login: string } | null;
  comments: { totalCount: number; nodes: (GqlText | null)[] };
}
interface Page<T> { totalCount: number; pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: (T | null)[] }
interface GqlPull {
  headRefOid: string;
  author: GqlAuthor | null;
  reviewThreads?: Page<GqlThread>;
  reviews?: Page<GqlReview>;
  comments?: Page<GqlText>;
}

const text = (c: GqlText): RawDiscussionText => ({
  id: c.id,
  author: c.author?.login ?? 'ghost',
  is_person: c.author?.__typename === 'User',
  body: c.body,
  created_at: c.submittedAt ?? c.createdAt ?? null,
  html_url: c.url,
});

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
  const comments = new Map<string, RawDiscussionText>();
  const total = { threads: 0, reviews: 0, comments: 0 };
  let missingReplies = 0;
  let head = '';
  let author = '';
  const cursor: Record<'threads' | 'reviews' | 'comments', string | null> = { threads: null, reviews: null, comments: null };
  const more = { threads: true, reviews: true, comments: true };

  for (let page = 0; page < MAX_PAGES && (more.threads || more.reviews || more.comments); page++) {
    const data = (await run(QUERY, {
      owner: repo.owner, name: repo.name, number, ...cursor,
      withThreads: more.threads, withReviews: more.reviews, withComments: more.comments,
    })) as { repository: { pullRequest: GqlPull | null } | null };
    const pr = data.repository?.pullRequest;
    if (!pr) throw new Error('GitHub returned no pull request');
    head = pr.headRefOid;
    author = pr.author?.login ?? 'ghost';

    for (const t of pr.reviewThreads?.nodes ?? []) {
      if (!t || threads.has(t.id)) continue;
      const own = t.comments.nodes.filter((c) => c != null).map(text);
      missingReplies += t.comments.totalCount - own.length;
      threads.set(t.id, {
        id: t.id,
        is_resolved: t.isResolved,
        is_outdated: t.isOutdated,
        resolved_by: t.resolvedBy?.login ?? null,
        path: t.path,
        line: t.line ?? t.originalLine,
        comments: own,
      });
    }
    for (const r of pr.reviews?.nodes ?? []) if (r) reviews.set(r.id, { ...text(r), state: r.state });
    for (const c of pr.comments?.nodes ?? []) if (c) comments.set(c.id, text(c));

    for (const [key, p] of [['threads', pr.reviewThreads], ['reviews', pr.reviews], ['comments', pr.comments]] as const) {
      if (!p) continue;
      total[key] = p.totalCount;
      more[key] = p.pageInfo.hasNextPage;
      cursor[key] = p.pageInfo.endCursor;
    }
  }

  const gap = (want: number, got: number) => Math.max(0, want - got);
  return {
    head_sha: head,
    author,
    threads: [...threads.values()],
    reviews: [...reviews.values()],
    comments: [...comments.values()],
    missing:
      gap(total.threads, threads.size) + gap(total.reviews, reviews.size) + gap(total.comments, comments.size) + missingReplies,
  };
}
