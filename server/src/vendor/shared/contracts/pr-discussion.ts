import { z } from 'zod';

/**
 * Everything people and bots wrote on a pull request, read live from GitHub (read only):
 * inline threads with replies, review summaries and conversation comments. Sorted by fixed
 * rules, no model. Identical copy lives in client/src/vendor/shared/contracts/pr-discussion.ts.
 */

export const DiscussionComment = z.object({
  id: z.string(),
  author: z.string(),
  /** False for bots and apps. */
  is_person: z.boolean(),
  /** Your own text that was not sent on GitHub yet. */
  is_draft: z.boolean(),
  /** Full text, never cut. */
  body: z.string(),
  created_at: z.string().nullable(),
  html_url: z.string(),
});
export type DiscussionComment = z.infer<typeof DiscussionComment>;

/**
 * `open_unanswered` - open, the PR author does not have the last word
 * `open_answered`   - open, the PR author wrote last, the reviewer has not closed it
 * `closed_unclear`  - closed, but the last word is not the author's, or replies are missing
 * `closed`          - closed and the PR author wrote last, or the reviewer closed the own comment
 */
export const DiscussionThreadStatus = z.enum(['open_unanswered', 'open_answered', 'closed_unclear', 'closed']);
export type DiscussionThreadStatus = z.infer<typeof DiscussionThreadStatus>;

export const DiscussionThread = z.object({
  id: z.string(),
  status: DiscussionThreadStatus,
  path: z.string(),
  line: z.number().int().nullable(),
  /** The commented lines changed after the comment. Not a proof of a fix. */
  is_outdated: z.boolean(),
  /** The comment is on a removed line, so `line` counts in the old file. */
  on_removed_line: z.boolean(),
  resolved_by: z.string().nullable(),
  comments: z.array(DiscussionComment),
});
export type DiscussionThread = z.infer<typeof DiscussionThread>;

/** A text outside the threads. Never sorted as "done": only a reader can tell what it says. */
export const DiscussionNote = DiscussionComment.extend({
  kind: z.enum(['review', 'conversation', 'commit', 'dismissal']),
  review_state: z.string().nullable(),
});
export type DiscussionNote = z.infer<typeof DiscussionNote>;

/** GET /pulls/:id/discussion */
export const PrDiscussion = z.object({
  fetched_at: z.string(),
  /** Changes with any new, edited or closed comment and with a new commit. */
  fingerprint: z.string(),
  /** State on GitHub at the moment of the read. */
  pr_state: z.enum(['open', 'closed', 'merged']),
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

// ---- Summary written by a model on top of the discussion ----

/** One thread or note the summary points to. */
export const SummaryRef = z.object({
  /** Id of the thread or note in PrDiscussion. */
  id: z.string(),
  author: z.string(),
  /** `file:line` for a thread, null for a note. */
  place: z.string().nullable(),
  html_url: z.string(),
});
export type SummaryRef = z.infer<typeof SummaryRef>;

export const SummarySource = SummaryRef.extend({
  /** Checked by code: `quote_by` wrote these words in this thread or note. */
  quote: z.string(),
  quote_by: z.string(),
  /** What the quote leaves out: a later comment here can say something else. */
  more_comments: z.number(),
  more_words: z.number(),
});
export type SummarySource = z.infer<typeof SummarySource>;

export const SummaryImportance = z.enum(['must', 'should', 'optional']);
export type SummaryImportance = z.infer<typeof SummaryImportance>;

export const SummaryCodeCheck = z.enum(['confirmed', 'not_confirmed', 'cannot_tell']);
export type SummaryCodeCheck = z.infer<typeof SummaryCodeCheck>;

export const SummaryItem = z.object({
  title: z.string(),
  detail: z.string(),
  importance: SummaryImportance,
  /** True when a fixed rule lifted the importance above the model's choice. */
  raised_by_rule: z.boolean(),
  /** The model's reading of the current code; `cannot_tell` whenever it saw no code. */
  code_check: SummaryCodeCheck,
  code_note: z.string(),
  sources: z.array(SummarySource),
});
export type SummaryItem = z.infer<typeof SummaryItem>;

/** GET/POST /pulls/:id/discussion/summary. Every thread and note is in at least one of the three lists. */
export const DiscussionSummary = z.object({
  generated_at: z.string(),
  model: z.string(),
  cost_usd: z.number().nullable(),
  /** PrDiscussion.fingerprint it was written for; another value means it is out of date. */
  fingerprint: z.string(),
  items: z.array(SummaryItem),
  /** `look`: not closed clearly, or a person other than the replying PR author wrote there, or a general comment, so it must not be folded away. */
  no_action: z.array(z.object({ ref: SummaryRef, reason: z.string(), look: z.boolean() })),
  /** Texts the model skipped, never got, misquoted or set aside against the rules: the reader must open them. */
  unplaced: z.array(SummaryRef),
  /** Items removed because no source had their words. */
  dropped: z.number(),
});
export type DiscussionSummary = z.infer<typeof DiscussionSummary>;

export const DiscussionSummaryResponse = z.object({ summary: DiscussionSummary.nullable() });
export type DiscussionSummaryResponse = z.infer<typeof DiscussionSummaryResponse>;
