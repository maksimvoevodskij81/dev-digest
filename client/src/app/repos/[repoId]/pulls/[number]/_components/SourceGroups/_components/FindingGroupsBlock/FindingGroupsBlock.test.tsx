import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReviewRecord } from "@devdigest/shared";
import extMessages from "../../../../../../../../../../messages/en/externalFindings.json";

// The network boundary: the hook that reads the groups.
const query = vi.hoisted(() => ({ value: {} as { data?: unknown; isError?: boolean } }));
vi.mock("@/lib/hooks/multi-agent", () => ({ usePullFindingGroups: () => query.value }));

import { FindingGroupsBlock } from "./FindingGroupsBlock";

afterEach(cleanup);

const finding = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: `title ${id}`, rationale: `why ${id}`, severity: "WARNING", file: "a.ts", start_line: 3, end_line: 6,
  accepted_at: null, dismissed_at: null, ...over,
});
const review = (id: string, source: string | null, findings: unknown[], over: Record<string, unknown> = {}) =>
  ({ id, source, kind: "review", agent_id: source ? null : id, agent_name: source ? null : "Sec", created_at: "2026-12-28T10:00:00Z", findings, ...over }) as unknown as ReviewRecord;

const reviews = [
  review("ag1", null, [finding("f1", { severity: "SUGGESTION" })]),
  review("cop", "copilot", [
    finding("f2", { source: "copilot", author: "bot", severity: "CRITICAL", title: "Check", html_url: "https://github.com/o/r/pull/1#c" }),
  ]),
];
const group = { key: "g", file: "a.ts", start_line: 3, end_line: 6, finding_ids: ["f1", "f2"], reporters: [] };

function ui(rs: ReviewRecord[] = reviews) {
  return (
    <NextIntlClientProvider locale="en" messages={{ externalFindings: extMessages }}>
      <FindingGroupsBlock prId="p1" reviews={rs} />
    </NextIntlClientProvider>
  );
}

describe("FindingGroupsBlock", () => {
  it("shows nothing without groups", () => {
    query.value = { data: { groups: [] } };
    const { container } = render(ui());
    // no group, no block
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a row with the agent title, the worst severity and the reporters", () => {
    query.value = { data: { groups: [group] } };
    render(ui());
    // the title is the agent finding's, not the comment's
    expect(screen.getByText("title f1")).toBeInTheDocument();
    // the worst severity of the members is shown
    expect(screen.getByText("Critical")).toBeInTheDocument();
    // the reporters' names are listed
    expect(screen.getByText("Found by Sec, bot")).toBeInTheDocument();
  });

  it("expanding shows both originals and a safe link", () => {
    query.value = { data: { groups: [group] } };
    render(ui());
    const btn = screen.getByRole("button", { name: /title f1/ });
    // closed at first
    expect(btn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(btn);
    // open after the click
    expect(btn).toHaveAttribute("aria-expanded", "true");
    // the agent's original rationale is shown
    expect(screen.getByText("why f1")).toBeInTheDocument();
    // the comment's original rationale is shown
    expect(screen.getByText("why f2")).toBeInTheDocument();
    // the comment links to GitHub through the safe URL
    expect(screen.getByRole("link", { name: "Open on GitHub" })).toHaveAttribute("href", "https://github.com/o/r/pull/1#c");
  });

  it("a filter that leaves one reporter removes the group", () => {
    query.value = { data: { groups: [group] } };
    // the page passes reviews already filtered: the comment is gone
    const { container } = render(ui([reviews[0]!]));
    // one reporter is no group
    expect(container).toBeEmptyDOMElement();
  });

  it("a failed request shows one line only", () => {
    query.value = { isError: true };
    render(ui());
    // small error line for this block
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
  });
});
