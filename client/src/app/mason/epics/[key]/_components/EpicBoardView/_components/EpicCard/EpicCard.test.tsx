import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonEpicBoard } from "@devdigest/shared/contracts/mason";
import masonEpic from "../../../../../../../../../messages/en/masonEpic.json";
import { epicBoard } from "../../epicBoard.fixture";
import { EpicCard } from "./EpicCard";

type Card = MasonEpicBoard["cards"][number];
const card = (key: string, over: Partial<Card> = {}): Card => ({
  ...JSON.parse(JSON.stringify(epicBoard.cards.find((c) => c.key === key))),
  ...over,
});

function setup(c: Card, jiraBase: string | null = "https://acme.example.net") {
  render(
    <NextIntlClientProvider locale="en" messages={{ masonEpic }}>
      <EpicCard card={c} jiraBase={jiraBase} />
    </NextIntlClientProvider>,
  );
}
afterEach(cleanup);

describe("EpicCard", () => {
  it("shows the PR, CI and read times, the wait and the cost", () => {
    setup(card("ABC-102"));
    expect(screen.getByRole("link", { name: "PR #41 in acme-api" })).toHaveAttribute("href", "https://github.com/acme/acme-api/pull/41");
    expect(screen.getByText(/open, read .*; CI passed, read /)).toBeInTheDocument();
    expect(screen.getByText("ABC-101 (package): merged, publish not confirmed")).toBeInTheDocument();
    expect(screen.getByText("Cost: $6.20")).toBeInTheDocument();
    expect(screen.getByText(/Jira status: In Progress, read /)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open ABC-102 in Jira" })).toHaveAttribute("href", "https://acme.example.net/browse/ABC-102");
    expect(screen.getByRole("link", { name: "Open ABC-102 on the Mason page" })).toHaveAttribute("href", "/mason/tickets/ABC-102");
  });

  it("says merge after KEY for a contract, split needed, and unknown cost never as 0", () => {
    setup(card("ABC-103", { costUsd: null }));
    expect(screen.getByText("Merge after ABC-102: contract ready")).toBeInTheDocument();
    expect(screen.getByText("Cost: unknown")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Mason page/ })).toBeNull();
    cleanup();
    setup(card("ABC-109"));
    expect(screen.getByText(/Split needed/)).toBeInTheDocument();
  });

  it("shows a broken card with its problems and the error text", () => {
    setup(card("ABC-106"));
    expect(screen.getByText("Could not read: state.json")).toBeInTheDocument();
    expect(screen.getByText("Note: state.json cannot be read")).toBeInTheDocument();
    expect(screen.getByText("Jira status: unknown")).toBeInTheDocument();
  });

  it("shows a reason code it does not know, as text", () => {
    setup(card("ABC-103", { why: "brand_new" }));
    expect(screen.getByText(/does not know: brand_new/)).toBeInTheDocument();
  });

  it("keeps comments and other Jira text as plain text", () => {
    const evil = "<img src=x onerror=alert(1)> [x](javascript:alert(1)) https://evil.example/x";
    const c = card("ABC-105");
    c.comments!.latest[0]!.text = evil;
    c.title = evil;
    setup(c);
    expect(screen.getAllByText(evil).length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelectorAll('a[href*="evil"], a[href^="javascript"]')).toHaveLength(0);
    // the comment says when it was read, and the text keeps its line breaks
    expect(screen.getByText(/5 comments, read /)).toBeInTheDocument();
    expect(screen.getAllByText(evil).at(-1)).toHaveStyle({ whiteSpace: "pre-wrap" });
  });

  it("says Mason has not read comments yet when there are none stored", () => {
    setup(card("ABC-103"));
    expect(screen.getByText(/Mason has not read comments yet/)).toBeInTheDocument();
  });

  it("renders no link for a bad PR url or a bad or missing Jira base", () => {
    const c = card("ABC-102");
    c.children[0]!.pr!.url = "javascript:alert(1)";
    setup(c, "http://acme.example.net");
    expect(screen.getByText(/PR #41 in acme-api \(no safe link\)/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Jira|PR #41/ })).toBeNull();
    cleanup();
    setup(card("ABC-102"), null);
    expect(screen.queryByRole("link", { name: /in Jira/ })).toBeNull();
  });

  it("tells a PR state or CI that the files do not say", () => {
    const c = card("ABC-102");
    Object.assign(c.children[0]!.pr!, { state: null, ci: null, asOf: null, ciAsOf: null });
    setup(c);
    expect(screen.getByText(/state unknown; CI unknown/)).toBeInTheDocument();
  });
});
