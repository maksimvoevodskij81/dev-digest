import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { DiscussionThread, PrDiscussion } from "@devdigest/shared/contracts/pr-discussion.js";
import messages from "../../../../../../../../messages/en/externalFindings.json";

let query: Record<string, unknown>;
vi.mock("@/lib/hooks/external-findings", () => ({ usePrDiscussion: () => query }));

vi.mock("@/components/translate", () => ({ Translate: () => null }));
vi.mock("./_components/WhatMatters", () => ({ WhatMatters: () => null }));

import { Discussion } from "./Discussion";

afterEach(cleanup);

const comment = (id: string, body = `body ${id}`) => ({
  id, author: "rev", is_person: true, is_draft: false, body, created_at: "2026-12-20T10:00:00Z", html_url: "https://github.com/acme/r/pull/1#x",
});
const thread = (id: string, status: DiscussionThread["status"]): DiscussionThread => ({
  id, status, path: "src/a.ts", line: 3, is_outdated: false, on_removed_line: false, resolved_by: null, comments: [comment(id)],
});
const data = (over: Partial<PrDiscussion> = {}): PrDiscussion => ({
  fetched_at: "2026-12-26T10:00:00Z", fingerprint: "f1", pr_state: "open", complete: true, loaded: 1, expected: 1,
  changes_requested_by: [], approved_by: [], threads: [], notes: [], ...over,
});
function show(q: Record<string, unknown>) {
  query = { data: undefined, isError: false, error: null, isFetching: false, fetchStatus: "idle", refetch: vi.fn(), ...q };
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
        threads: [thread("done", "closed"), thread("answered", "open_answered"), thread("quiet", "closed_unclear"), thread("open", "open_unanswered")],
      }),
    });
    const top = screen.getByRole("region", { name: "Needs a look" });
    // expected: unanswered first, then closed but unclear, then answered
    expect(within(top).getAllByText(/^body /).map((e) => e.textContent)).toEqual(["body open", "body quiet", "body answered"]);
    // expected: the closed thread is on the page too, outside the top list
    expect(within(top).queryByText("body done")).toBeNull();
    expect(screen.getByText("body done")).toBeTruthy();
  });

  it("folds everything on a merged PR but counts what had no clear answer", () => {
    show({
      data: data({
        pr_state: "merged", changes_requested_by: ["rev"],
        threads: [thread("done", "closed"), thread("open", "open_unanswered")],
        notes: [{ ...comment("n"), kind: "review", review_state: "APPROVED" }],
      }),
    });
    // expected: nothing on top and no red alert
    expect(screen.queryByText(/Needs a look/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    // expected: the open thread is counted in the folded title, and every text is still on the page
    expect(screen.getByText("Threads (2) · 1 without a clear answer")).toBeTruthy();
    for (const id of ["done", "open", "n"]) expect(screen.getByText(`body ${id}`).closest("details")).toBeTruthy();
  });

  it("a gap stays red on a merged PR", () => {
    show({ data: data({ pr_state: "merged", complete: false, loaded: 1, expected: 2 }) });
    // expected: merged does not silence the completeness warning
    expect(screen.getByRole("alert").textContent).toContain("Only 1 of at least 2");
  });

  it("warns in red and does not claim completeness when something is missing", () => {
    show({ data: data({ complete: false, loaded: 3, expected: 5 }) });
    // expected: a visible gap, no "all loaded" text
    expect(screen.getByRole("alert").textContent).toContain("Only 3 of at least 5 comments");
    expect(screen.queryByText(/on GitHub loaded/)).toBeNull();
  });

  it("a failed refresh keeps the old list but warns", () => {
    show({ data: data({ threads: [thread("old", "open_unanswered")] }), isError: true, error: new Error("GitHub down") });
    // expected: the old thread stays, with an alert and no "all loaded"
    expect(screen.getByText("body old")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("GitHub down");
    expect(screen.queryByText(/on GitHub loaded/)).toBeNull();
  });

  it("says it is still reading instead of showing nothing or old claims", () => {
    show({ fetchStatus: "paused" });
    // expected: offline before the first read is not a blank block
    expect(screen.getByText(/Reading comments/)).toBeTruthy();
    cleanup();
    show({ data: data(), isFetching: true, fetchStatus: "fetching" });
    // expected: a cached list does not claim to be complete while a new read runs
    expect(screen.queryByText(/on GitHub loaded/)).toBeNull();
  });

  it("a failed first load shows no empty state", () => {
    show({ isError: true, error: new Error("no token") });
    // expected: an error, never "no open threads"
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/No open threads/)).toBeNull();
  });

  it("folds only long bot texts, says how much is hidden, and opens it", () => {
    const body = `${"x".repeat(600)}THE CONDITION`;
    const note = { ...comment("n", body), kind: "review" as const, review_state: "APPROVED" };
    show({ data: data({ notes: [note] }) });
    // expected: a person's text is whole from the start
    expect(screen.getByText(/THE CONDITION/)).toBeTruthy();
    cleanup();
    show({ data: data({ notes: [{ ...note, is_person: false }] }) });
    // expected: for a bot the cut is visible and the end appears after a click
    expect(screen.queryByText(/THE CONDITION/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the rest (13 more characters)" }));
    expect(screen.getByText(/THE CONDITION/)).toBeTruthy();
  });

  it("shows who requested changes, and never loads foreign HTML or images", () => {
    show({ data: data({ changes_requested_by: ["rev"], threads: [{ ...thread("t", "open_unanswered"), comments: [comment("t", "<img src=x> ![y](https://evil.tld/y) **bold**")] }] }) });
    // expected: a blocking decision is an alert even without a comment
    expect(screen.getByRole("alert").textContent).toBe("Changes requested by rev");
    // expected: Markdown is rendered, an unknown tag stays visible as text, nothing is fetched
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getByText(/<img src=x>/)).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  describe("short form", () => {
    const empty = { loaded: 0, expected: 0 };
    const isShort = () => screen.queryByText(/^0 comments, read at /) !== null;

    it("is one row with the title, the read time and Refresh for a clean, empty, open PR", () => {
      show({ data: data(empty) });
      // expected: the short text and the refresh button, no section headings
      expect(isShort()).toBe(true);
      expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
      expect(screen.queryByText(/Needs a look/)).toBeNull();
    });

    it("keeps the full form for a failed read, an incomplete read and requested changes", () => {
      show({ data: data(empty), isError: true, error: new Error("GitHub down") });
      // expected: a failed read is never short
      expect(isShort()).toBe(false);
      expect(screen.getByRole("alert").textContent).toContain("GitHub down");
      cleanup();
      show({ data: data({ ...empty, complete: false, expected: 2 }) });
      // expected: an incomplete read is never short
      expect(isShort()).toBe(false);
      cleanup();
      show({ data: data({ ...empty, changes_requested_by: ["rev"] }) });
      // expected: a blocking decision is never short
      expect(isShort()).toBe(false);
      expect(screen.getByRole("alert").textContent).toBe("Changes requested by rev");
    });

    it("keeps the full form for a merged PR and when there is a comment", () => {
      show({ data: data({ ...empty, pr_state: "merged" }) });
      // expected: ended PRs keep their text
      expect(isShort()).toBe(false);
      cleanup();
      show({ data: data({ threads: [thread("t", "open_unanswered")] }) });
      // expected: a comment means the full list
      expect(isShort()).toBe(false);
    });
  });
});
