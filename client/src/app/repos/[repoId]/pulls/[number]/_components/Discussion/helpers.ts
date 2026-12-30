import type { DiscussionThread } from "@devdigest/shared/contracts/pr-discussion.js";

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
