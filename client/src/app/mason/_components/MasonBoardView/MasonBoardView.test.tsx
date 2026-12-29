import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonBoardItem } from "@devdigest/shared/contracts/mason";
import masonBoard from "../../../../../messages/en/masonBoard.json";
import masonCommon from "../../../../../messages/en/masonCommon.json";
import { ApiError } from "@/lib/api";

const h = vi.hoisted(() => ({ board: {} as Record<string, unknown>, refresh: vi.fn() }));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/hooks/mason", () => ({ useMasonBoard: () => h.board }));

import { MasonBoardView } from "./MasonBoardView";

const item = (o: Partial<MasonBoardItem>): MasonBoardItem => ({
  key: "A-1", kind: "feature", stage: "build", park: null, openItems: 0,
  tokens: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.5, ...o,
});

const TICKETS = [
  item({ key: "IDLE-1" }),
  item({ key: "PARK-1", park: "waiting for answer" }),
  item({ key: "OPEN-1", openItems: 2, tokens: null, costUsd: null }),
];

const base = { isLoading: false, isError: false, isFetching: false, dataUpdatedAt: 0 };

function setup() {
  render(
    <NextIntlClientProvider locale="en" messages={{ masonBoard, masonCommon }}>
      <MasonBoardView />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.refresh = vi.fn();
  h.board = { ...base, data: { tickets: TICKETS, skipped: [] }, refresh: h.refresh };
});
afterEach(cleanup);

describe("MasonBoardView", () => {
  it("lists tickets, badges the ones that need the owner and filters", () => {
    setup();
    // header cells and one row per ticket (+ header row)
    expect(screen.getAllByRole("columnheader").length).toBe(5);
    expect(screen.getAllByRole("row")).toHaveLength(4);
    // each row says its status in words; a parked one also says why
    expect(within(screen.getByRole("row", { name: /PARK-1/ })).getByText("Parked")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /PARK-1/ })).getByText("waiting for answer")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /OPEN-1/ })).getByText("Needs you")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /IDLE-1/ })).getByText("Working")).toBeInTheDocument();
    // a missing cost shows a dash; link goes to the ticket page
    expect(within(screen.getByRole("row", { name: /OPEN-1/ })).getAllByText("-").length).toBe(1);
    expect(screen.getByRole("link", { name: "IDLE-1" })).toHaveAttribute("href", "/mason/tickets/IDLE-1");
    // filter "Needs you" hides the idle ticket
    const btn = screen.getByRole("button", { name: "Needs you" });
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("link", { name: "IDLE-1" })).toBeNull();
    expect(screen.getByRole("link", { name: "PARK-1" })).toBeInTheDocument();
  });

  it("shows the empty states without an error", () => {
    h.board = { ...base, data: { tickets: [], skipped: [] }, refresh: h.refresh };
    setup();
    // no tickets: empty text, no table
    expect(screen.getByText("No active tickets")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    // archive tab has its own empty state
    fireEvent.click(screen.getByRole("tab", { name: "Archive (0)" }));
    expect(screen.getByText("Nothing in the archive")).toBeInTheDocument();
    cleanup();
    h.board = { ...base, data: { tickets: [item({ key: "IDLE-1" })], skipped: [] }, refresh: h.refresh };
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Needs you" }));
    // filter with no match
    expect(screen.getByText("No ticket needs you")).toBeInTheDocument();
  });

  it("lists skipped tickets and keeps the others", () => {
    h.board = { ...base, data: { tickets: TICKETS, skipped: [{ key: "OLD-1", reason: "old-flow folder" }] }, refresh: h.refresh };
    setup();
    // count, key and reason are visible; board rows remain
    expect(screen.getByText("1 folder without a ticket")).toBeInTheDocument();
    expect(screen.getByText(/OLD-1.*old-flow folder/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "IDLE-1" })).toBeInTheDocument();
  });

  it("renders markup in ticket fields as text", () => {
    h.board = { ...base, data: { tickets: [item({ kind: "<img src=x onerror=alert(1)>" })], skipped: [] }, refresh: h.refresh };
    setup();
    // shown as text, no img element
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
  });

  it("shows the error state, not the empty state, on a Mason error", () => {
    h.board = { ...base, isError: true, data: undefined, error: new ApiError("x", 503, "MASON_HOME_MISSING"), refresh: h.refresh };
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent(/home folder is missing/i);
    expect(screen.queryByText("No active tickets")).toBeNull();
  });

  it("links to the Epic board, also while the Epic is done and in Archive", () => {
    h.board = { ...base, data: { tickets: [item({ key: "ABC-100", kind: "epic", stage: "done" }), item({ key: "IDLE-1" })], skipped: [] }, refresh: h.refresh };
    setup();
    // the Epic is in Archive, but its link is above the tabs
    expect(screen.queryByRole("link", { name: "ABC-100" })).toHaveAttribute("href", "/mason/epics/ABC-100");
    expect(screen.getByRole("navigation", { name: "Epic boards" })).toBeInTheDocument();
    cleanup();
    h.board = { ...base, data: { tickets: [item({ key: "IDLE-1" })], skipped: [] }, refresh: h.refresh };
    setup();
    // no Epic, no link line
    expect(screen.queryByRole("navigation", { name: "Epic boards" })).toBeNull();
  });

  it("refresh button calls the hook refresh once", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  it("splits the board into accessible Active and Archive tabs (AC-2, AC-45)", () => {
    h.board = {
      ...base,
      data: {
        tickets: [item({ key: "TA-706", stage: "gate", openItems: 1 }), item({ key: "DONE-1", stage: "done" })],
        skipped: [
          { key: "OLD-1", reason: "old-flow" },
          { key: "OLD-2", reason: "old-flow" },
          { key: "NOSTATE-1", reason: "no state.json" },
        ],
      },
      refresh: h.refresh,
    };
    setup();
    // active tab is selected: gate ticket and the non-old-flow warning only
    expect(screen.getByRole("tab", { name: "Active (1)" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Archive (3)" })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tabpanel")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "TA-706" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "DONE-1" })).toBeNull();
    expect(screen.getByText("1 folder without a ticket")).toBeInTheDocument();
    expect(screen.getByText(/NOSTATE-1.*no state\.json/)).toBeInTheDocument();
    expect(screen.queryByText(/OLD-1/)).toBeNull();
    expect(screen.queryByText(/old-flow folders/)).toBeNull();

    // archive tab: done ticket, collapsed old-flow list, no active ticket or warning
    fireEvent.click(screen.getByRole("tab", { name: "Archive (3)" }));
    expect(screen.getByRole("tab", { name: "Archive (3)" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("link", { name: "DONE-1" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "TA-706" })).toBeNull();
    expect(screen.queryByText("1 folder without a ticket")).toBeNull();
    const summary = screen.getByText("2 old-flow folders");
    expect(summary.closest("details")).not.toHaveAttribute("open");
    expect(within(summary.closest("details") as HTMLElement).getByText("OLD-2", { exact: false })).toBeInTheDocument();
    // no filter buttons on archive
    expect(screen.queryByRole("button", { name: "Needs you" })).toBeNull();
  });
  it("moves between tabs with the arrow keys and links only the selected tab to the panel", () => {
    h.board = {
      ...base,
      data: { tickets: [item({ key: "TA-706", stage: "gate", openItems: 1 }), item({ key: "DONE-1", stage: "done" })], skipped: [] },
      refresh: h.refresh,
    };
    setup();
    const active = screen.getByRole("tab", { name: "Active (1)" });
    // expected: only the selected tab points at the panel that is in the DOM
    expect(active).toHaveAttribute("aria-controls", "mason-panel-active");
    expect(screen.getByRole("tab", { name: "Archive (1)" })).not.toHaveAttribute("aria-controls");
    fireEvent.keyDown(active, { key: "ArrowRight" });
    const archive = screen.getByRole("tab", { name: "Archive (1)" });
    // expected: ArrowRight selects and focuses Archive
    expect(archive).toHaveAttribute("aria-selected", "true");
    expect(archive).toHaveFocus();
    fireEvent.keyDown(archive, { key: "Home" });
    // expected: Home goes back to Active
    expect(screen.getByRole("tab", { name: "Active (1)" })).toHaveAttribute("aria-selected", "true");
  });
});
