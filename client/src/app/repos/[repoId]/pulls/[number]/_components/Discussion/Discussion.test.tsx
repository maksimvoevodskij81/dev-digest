import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { DiscussionThread, PrDiscussion } from "@devdigest/shared/contracts/pr-discussion.js";
import messages from "../../../../../../../../messages/en/externalFindings.json";

let query: Record<string, unknown>;
vi.mock("@/lib/hooks/external-findings", () => ({ usePrDiscussion: () => query }));

import { Discussion } from "./Discussion";

afterEach(cleanup);

const comment = (id: string, body = `body ${id}`) => ({
  id, author: "rev", source: "human", body, created_at: "2026-12-20T10:00:00Z", html_url: "https://github.com/acme/r/pull/1#x",
});
const thread = (id: string, status: DiscussionThread["status"]): DiscussionThread => ({
  id, status, path: "src/a.ts", line: 3, is_outdated: false, resolved_by: null, comments: [comment(id)],
});
const data = (over: Partial<PrDiscussion> = {}): PrDiscussion => ({
  fetched_at: "2026-12-26T10:00:00Z", head_sha: "s", complete: true, loaded: 1, expected: 1,
  changes_requested_by: [], approved_by: [], threads: [], notes: [], ...over,
});
function show(q: Record<string, unknown>) {
  query = { data: undefined, isError: false, error: null, isFetching: false, refetch: vi.fn(), ...q };
  render(
    <NextIntlClientProvider locale="en" messages={{ externalFindings: messages }}>
      <Discussion prId="p1" />
    </NextIntlClientProvider>,
  );
}

describe("Discussion", () => {
  it("keeps every thread that is not closed on top and folds only closed ones", () => {
    show({
      data: data({
        threads: [thread("done", "closed"), thread("answered", "open_answered"), thread("quiet", "closed_unanswered"), thread("open", "open_unanswered")],
      }),
    });
    const top = screen.getByRole("region", { name: "Needs a look" });
    // expected: unanswered first, then closed without an answer, then answered
    expect(within(top).getAllByText(/^body /).map((e) => e.textContent)).toEqual(["body open", "body quiet", "body answered"]);
    // expected: the closed thread is on the page too, outside the top list
    expect(within(top).queryByText("body done")).toBeNull();
    expect(screen.getByText("body done")).toBeTruthy();
  });

  it("warns in red and does not claim completeness when something is missing", () => {
    show({ data: data({ complete: false, loaded: 3, expected: 5 }) });
    // expected: a visible gap, no "all loaded" text
    expect(screen.getByRole("alert").textContent).toContain("Only 3 of 5 comments");
    expect(screen.queryByText(/on GitHub loaded/)).toBeNull();
  });

  it("a failed refresh keeps the old list but warns", () => {
    show({ data: data({ threads: [thread("old", "open_unanswered")] }), isError: true, error: new Error("GitHub down") });
    // expected: the old thread stays, with an alert and no "all loaded"
    expect(screen.getByText("body old")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("GitHub down");
    expect(screen.queryByText(/on GitHub loaded/)).toBeNull();
  });

  it("a failed first load shows no empty state", () => {
    show({ isError: true, error: new Error("no token") });
    // expected: an error, never "no open threads"
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/No open threads/)).toBeNull();
  });

  it("says how much of a long text is folded and opens it", () => {
    const body = `${"x".repeat(400)}THE CONDITION`;
    show({ data: data({ notes: [{ ...comment("n", body), kind: "review", review_state: "APPROVED" }] }) });
    // expected: the cut is visible and the end appears after a click
    expect(screen.queryByText(/THE CONDITION/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the rest (13 more characters)" }));
    expect(screen.getByText(/THE CONDITION/)).toBeTruthy();
  });

  it("shows who requested changes, and foreign text as plain text", () => {
    show({ data: data({ changes_requested_by: ["rev"], threads: [{ ...thread("t", "open_unanswered"), comments: [comment("t", "<img src=x> **bold**")] }] }) });
    // expected: a blocking decision is an alert even without a comment
    expect(screen.getByRole("alert").textContent).toBe("Changes requested by rev");
    // expected: no HTML or markdown is rendered
    expect(screen.getByText("<img src=x> **bold**")).toBeTruthy();
  });
});
