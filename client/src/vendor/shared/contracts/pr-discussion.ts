import { z } from 'zod';

/**
 * Everything people and bots wrote on a pull request, read live from GitHub (read only):
 * inline threads with replies, review summaries and conversation comments. Sorted by fixed
 * rules, no model. Identical copy lives in client/src/vendor/shared/contracts/pr-discussion.ts.
 */

export const DiscussionComment = z.object({
  id: z.string(),
  author: z.string(),
  source: z.string(),
  /** Full text, never cut. */
  body: z.string(),
  created_at: z.string().nullable(),
  html_url: z.string(),
});
export type DiscussionComment = z.infer<typeof DiscussionComment>;

/**
 * `open_unanswered`   - open, the PR author does not have the last word
 * `open_answered`     - open, the PR author wrote last, the reviewer has not closed it
 * `closed_unanswered` - closed by the PR author (or unknown) without the author's last word
 * `closed`            - closed with the author's answer, or closed by somebody else
 */
export const DiscussionThreadStatus = z.enum(['open_unanswered', 'open_answered', 'closed_unanswered', 'closed']);
export type DiscussionThreadStatus = z.infer<typeof DiscussionThreadStatus>;

export const DiscussionThread = z.object({
  id: z.string(),
  status: DiscussionThreadStatus,
  path: z.string(),
  line: z.number().int().nullable(),
  /** The commented lines changed after the comment. Not a proof of a fix. */
  is_outdated: z.boolean(),
  resolved_by: z.string().nullable(),
  comments: z.array(DiscussionComment),
});
export type DiscussionThread = z.infer<typeof DiscussionThread>;

/** A text outside the threads. Never sorted as "done": only a reader can tell what it says. */
export const DiscussionNote = DiscussionComment.extend({
  kind: z.enum(['review', 'conversation']),
  review_state: z.string().nullable(),
});
export type DiscussionNote = z.infer<typeof DiscussionNote>;

/** GET /pulls/:id/discussion */
export const PrDiscussion = z.object({
  fetched_at: z.string(),
  head_sha: z.string(),
  /** False when GitHub reports more than was read, or something could not be placed. */
  complete: z.boolean(),
  /** Texts shown on the page / texts GitHub says exist. */
  loaded: z.number().int(),
  expected: z.number().int(),
  /** Reviewers whose latest decision is "changes requested". */
  changes_requested_by: z.array(z.string()),
  approved_by: z.array(z.string()),
  threads: z.array(DiscussionThread),
  notes: z.array(DiscussionNote),
});
export type PrDiscussion = z.infer<typeof PrDiscussion>;
