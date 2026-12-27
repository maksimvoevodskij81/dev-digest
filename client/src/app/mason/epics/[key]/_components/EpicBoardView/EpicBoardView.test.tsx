import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonEpicBoard } from "@devdigest/shared/contracts/mason";
import masonEpic from "../../../../../../../messages/en/masonEpic.json";
import masonCommon from "../../../../../../../messages/en/masonCommon.json";
import { ApiError } from "@/lib/api";
import { epicBoard } from "./epicBoard.fixture";

const h = vi.hoisted(() => ({ q: {} as Record<string, unknown>, refresh: vi.fn() }));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/hooks/mason", () => ({ useMasonEpicBoard: () => h.q }));

import { EpicBoardView } from "./EpicBoardView";

const base = { isLoading: false, isError: false, isFetching: false, dataUpdatedAt: 1_700_000_000_000, fetchStatus: "idle" };
const clone = (): MasonEpicBoard => JSON.parse(JSON.stringify(epicBoard));

function setup(key = "ABC-100") {
  render(
    <NextIntlClientProvider locale="en" messages={{ masonEpic, masonCommon }}>
      <EpicBoardView epicKey={key} />
    </NextIntlClientProvider>,
  );
}
const withData = (data: unknown, extra: object = {}) => {
  h.q = { ...base, data, refresh: h.refresh, ...extra };
};

beforeEach(() => {
  h.refresh = vi.fn();
  withData(clone());
});
afterEach(cleanup);

describe("EpicBoardView", () => {
  it("shows seven columns with counts and every card once", () => {
    setup();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(7);
    for (const c of epicBoard.cards) expect(screen.getAllByRole("heading", { level: 3, name: c.key })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 2, name: "Needs you (3)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Questions (0)" })).toBeInTheDocument();
    const region = screen.getByRole("region", { name: /Epic columns/ });
    expect(region).toHaveAttribute("tabindex", "0");
    // an empty known column says so
    expect(within(screen.getByRole("heading", { level: 2, name: "Questions (0)" }).closest("section")!).getByText("No tickets")).toBeInTheDocument();
  });

  it("keeps a card whose column the page does not know", () => {
    const b = clone();
    b.cards[0]!.column = "future_column";
    withData(b);
    setup();
    expect(screen.getByRole("heading", { level: 2, name: "future_column (1)" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3, name: "ABC-101" })).toHaveLength(1);
  });

  it("shows the plan, merged count, cost and the cost that is unknown", () => {
    const b = clone();
    b.totals.costUnknown = ["ABC-106"];
    withData(b);
    setup();
    expect(screen.getByText(/Plan approved, version 2/)).toBeInTheDocument();
    expect(screen.getByText(/1 of 6 merged/)).toHaveTextContent("Cost: $14.70, not counting ABC-106 (unknown)");
    expect(screen.getByRole("link", { name: "Open ABC-100 in Jira" })).toHaveAttribute("href", "https://acme.example.net/browse/ABC-100");
  });

  it.each([
    ["none", /No plan file yet/],
    ["waiting", /waits for approval/],
    ["edited", /was edited/],
    ["unreadable", /The plan file cannot be read/],
  ])("tells the plan state %s", (status, text) => {
    const b = clone();
    b.plan.status = status;
    withData(b);
    setup();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("shows a loading skeleton, then no Epic ticket text", () => {
    withData(undefined, { isLoading: true, fetchStatus: "fetching" });
    setup();
    expect(screen.getByLabelText("Loading the Epic board")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });

  it("shows an empty state for no tickets", () => {
    const b = clone();
    b.cards = [];
    withData(b);
    setup();
    expect(screen.getByText("No tickets in this Epic")).toBeInTheDocument();
  });

  it("shows a Mason error on first load and the update text for an old engine", () => {
    withData(undefined, { isError: true, error: new ApiError("x", 502, "MASON_UNSUPPORTED_SCHEMA") });
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("Update DevDigest or flow-engine");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("says not found for a 404 and for a key that is not a key", () => {
    withData(undefined, { isError: true, error: new ApiError("x", 404, "not_found") });
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent(/Epic not found/);
    cleanup();
    withData(undefined, { fetchStatus: "idle" });
    setup("abc");
    expect(screen.getByRole("alert")).toHaveTextContent(/Epic not found/);
  });

  it("keeps the old cards and shows Not updated since with Retry when a refresh fails", () => {
    withData(clone(), { isError: true, error: new ApiError("x", 504, "MASON_TIMEOUT") });
    setup();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(6);
    expect(screen.getByRole("alert")).toHaveTextContent(/Not updated since/);
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Retry" }));
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  it("has no write control: the only buttons are Refresh (and Retry)", () => {
    setup();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Refresh"]);
  });

  it("makes links and the comments toggle focusable", () => {
    setup();
    const region = screen.getByRole("region", { name: /Epic columns/ });
    const summary = within(region).getByText(/5 comments, read/);
    expect(summary.tagName).toBe("SUMMARY");
    for (const el of [...screen.getAllByRole("link"), region]) {
      el.focus();
      expect(document.activeElement).toBe(el);
    }
  });
});
