import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { DiscussionSummary, SummaryRef } from "@devdigest/shared/contracts/pr-discussion.js";
import messages from "../../../../../../../../../../messages/en/externalFindings.json";

let summary: DiscussionSummary | null;
let mutation: Record<string, unknown>;
vi.mock("@/lib/hooks/external-findings", () => ({
  useDiscussionSummary: () => ({ data: { summary } }),
  useGenerateDiscussionSummary: () => mutation,
}));

// its own test covers the setting and the call
vi.mock("@/components/translate", () => ({ Translate: ({ text }: { text: string }) => <button data-text={text}>Translate</button> }));

import { WhatMatters } from "./WhatMatters";

afterEach(cleanup);

const ref = (id: string, author = "rev"): SummaryRef => ({ id, author, place: "src/a.ts:3", html_url: "https://github.com/acme/r/pull/1#x" });
const make = (over: Partial<DiscussionSummary> = {}): DiscussionSummary => ({
  generated_at: "2026-12-26T10:00:00Z", model: "m", cost_usd: 0.02, fingerprint: "f1", items: [], no_action: [], unplaced: [], dropped: 0, ...over,
});
function show(sum: DiscussionSummary | null, m: Record<string, unknown> = {}) {
  summary = sum;
  mutation = { mutate: vi.fn(), isPending: false, isError: false, error: null, ...m };
  render(
    <NextIntlClientProvider locale="en" messages={{ externalFindings: messages }}>
      <WhatMatters prId="p1" fingerprint="f1" />
    </NextIntlClientProvider>,
  );
}

describe("WhatMatters", () => {
  it("calls the model only on a click", () => {
    show(null);
    // expected: opening the page costs nothing
    expect(mutation.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    expect(mutation.mutate).toHaveBeenCalledTimes(1);
  });

  it("shows an item with its importance, quote and a link to the source", () => {
    show(make({
      items: [{ title: "Lost rows", detail: "d", importance: "must", raised_by_rule: true, code_check: "cannot_tell", code_note: "", sources: [{ ...ref("t1", "copilot"), quote: "rows are lost", quote_by: "rev", more_comments: 1, more_words: 9 }] }],
    }));
    // expected: the reader can always open the original
    expect(screen.getByRole("link", { name: "copilot · a.ts:3" }).getAttribute("href")).toBe("https://github.com/acme/r/pull/1#x");
    expect(screen.getByText("Must")).toBeTruthy();
    // expected: the page says that the thread has more than the quote
    expect(screen.getByText(/Not shown here: 9 words, 1 other comments/)).toBeTruthy();
    // expected: the translation gets the whole point, not only its title
    expect(screen.getByRole("button", { name: "Translate" }).getAttribute("data-text")).toBe("Lost rows\nd");
    expect(screen.getByText("rev: rows are lost")).toBeTruthy();
    expect(screen.getByText("The model did not check this in the code.")).toBeTruthy();
    // expected: a fresh and full summary has no warnings
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns when the summary is out of date or does not cover a text", () => {
    show(make({ fingerprint: "old", unplaced: [ref("n1", "colleague")] }));
    const alerts = screen.getAllByRole("alert").map((a) => a.textContent);
    // expected: two red lines, the second one names the skipped text
    expect(alerts[0]).toContain("changed after this summary");
    expect(alerts[1]).toContain("colleague");
  });

  it("folds only what is safe to fold, and counts removed points", () => {
    show(make({ dropped: 1, no_action: [{ ref: ref("a", "bot"), reason: "closed", look: false }, { ref: ref("b"), reason: "just praise", look: true }] }));
    // expected: the person's text is outside the fold, the closed bot thread is inside
    expect(screen.getByText(/just praise/).closest("details")).toBeNull();
    expect(screen.getByText(/closed/).closest("details")).not.toBeNull();
    // expected: a removed point is announced, and the page does not claim that nothing was found
    expect(screen.queryByText(/found nothing/)).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("not found in the comments: 1");
  });

  it("a failed run says so and keeps the last summary", () => {
    show(make(), { isError: true, error: new Error("no key") });
    // expected: an error, not a silent old result
    expect(screen.getByRole("alert").textContent).toContain("no key");
    expect(screen.getByText(/found nothing/)).toBeTruthy();
  });
});
