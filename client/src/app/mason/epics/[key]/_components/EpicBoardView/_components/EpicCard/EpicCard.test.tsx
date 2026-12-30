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
    expect(screen.getByText("Depends on")).toBeInTheDocument();
    expect(screen.getByText("ABC-101 (package): merged, publish not confirmed")).toBeInTheDocument();
    expect(screen.getByText(/usage ≈ \$6\.20/)).toBeInTheDocument();
    for (const a of screen.getAllByRole("link").filter((l) => l.getAttribute("href")!.startsWith("https://"))) {
      expect(a).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(screen.getByText(/Jira status: In Progress, read /)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open ABC-102 in Jira" })).toHaveAttribute("href", "https://acme.example.net/browse/ABC-102");
    expect(screen.getByRole("link", { name: "Open ABC-102 on the Mason page" })).toHaveAttribute("href", "/mason/tickets/ABC-102");
  });

  it("says merge after KEY for a contract, split needed, and unknown cost never as 0", () => {
    setup(card("ABC-102", { costUsd: null }));
    expect(screen.getByText(/usage unknown/)).toBeInTheDocument();
    expect(screen.queryByText(/usage ≈ \$0/)).toBeNull();
    cleanup();
    setup(card("ABC-103"));
    expect(screen.getByText("Merge after ABC-102: contract ready")).toBeInTheDocument();
    // not started and cost 0: no cost, no Mason page link
    expect(screen.queryByText(/usage/)).toBeNull();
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

  it.each(["brand_new", "constructor", "__proto__"])("shows the reason code %s as text, no raw key", (why) => {
    setup(card("ABC-103", { why }));
    expect(screen.getByText(`Reason not known to this page: ${why}`)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/masonEpic\./);
  });

  it("counts the parts without the abandoned ones", () => {
    const c = card("ABC-102");
    c.children = [
      { ...c.children[0]!, id: "c1", status: "done" },
      { ...c.children[0]!, id: "c2", status: "building", pr: null },
      { ...c.children[0]!, id: "c3", status: "abandoned", pr: null },
    ];
    setup(c);
    expect(screen.getByText(/1 of 2 parts done/)).toBeInTheDocument();
  });

  it("says how many comments are shown when there are more", () => {
    setup(card("ABC-105"));
    expect(screen.getByText("Latest 1 shown.")).toBeInTheDocument();
    cleanup();
    const c = card("ABC-105");
    c.comments!.total = 1;
    setup(c);
    expect(screen.queryByText(/Latest 1 shown/)).toBeNull();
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

  it("shows nothing about comments when none are stored", () => {
    setup(card("ABC-103"));
    expect(screen.queryByText(/comment/i)).toBeNull();
  });

  it("renders no link for a bad PR url or a bad or missing Jira base", () => {
    const c = card("ABC-102");
    c.children[0]!.pr!.url = "javascript:alert(1)";
    setup(c, "http://acme.example.net");
    expect(screen.getByText(/PR #41 in acme-api \(no safe link\)/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Jira|PR #41/ })).toBeNull();
    cleanup();
    const noUrl = card("ABC-102");
    noUrl.children[0]!.pr!.url = null;
    setup(noUrl);
    expect(screen.getByText(/PR #41 in acme-api \(no safe link\)/)).toBeInTheDocument();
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
