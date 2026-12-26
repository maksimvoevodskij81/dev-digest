import type { DiscussionComment, DiscussionThread } from "@devdigest/shared/contracts/pr-discussion.js";

/** Longer bot texts start folded, with a visible "show the rest" button. */
export const PREVIEW_CHARS = 600;

/** A person's text is never folded: the condition that matters is often in its last line. */
export function preview({ body, is_person }: Pick<DiscussionComment, "body" | "is_person">): { text: string; hidden: number } {
  if (is_person || body.length <= PREVIEW_CHARS) return { text: body, hidden: 0 };
  return { text: body.slice(0, PREVIEW_CHARS), hidden: body.length - PREVIEW_CHARS };
}

const ATTENTION_ORDER = ["open_unanswered", "closed_unclear", "open_answered"];

/** Only `closed` goes to the folded list; a status this page does not know stays on top. */
export function splitThreads(threads: DiscussionThread[]): { attention: DiscussionThread[]; closed: DiscussionThread[] } {
  return {
    attention: threads
      .filter((t) => t.status !== "closed")
      .sort((a, b) => ATTENTION_ORDER.indexOf(a.status) - ATTENTION_ORDER.indexOf(b.status)),
    closed: threads.filter((t) => t.status === "closed"),
  };
}
