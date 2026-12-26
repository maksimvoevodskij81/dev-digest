import type { DiscussionThread } from "@devdigest/shared/contracts/pr-discussion.js";

/** Longer texts start folded, with a visible "show the rest" button. */
export const PREVIEW_CHARS = 400;

export function preview(body: string): { text: string; hidden: number } {
  if (body.length <= PREVIEW_CHARS) return { text: body, hidden: 0 };
  return { text: body.slice(0, PREVIEW_CHARS), hidden: body.length - PREVIEW_CHARS };
}

const ATTENTION_ORDER = ["open_unanswered", "closed_unanswered", "open_answered"];

/** Only `closed` goes to the folded list; a status this page does not know stays on top. */
export function splitThreads(threads: DiscussionThread[]): { attention: DiscussionThread[]; closed: DiscussionThread[] } {
  return {
    attention: threads
      .filter((t) => t.status !== "closed")
      .sort((a, b) => ATTENTION_ORDER.indexOf(a.status) - ATTENTION_ORDER.indexOf(b.status)),
    closed: threads.filter((t) => t.status === "closed"),
  };
}
