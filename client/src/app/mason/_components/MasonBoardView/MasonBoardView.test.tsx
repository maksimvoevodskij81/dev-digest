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
    expect(screen.getAllByRole("columnheader").length).toBe(7);
    expect(screen.getAllByRole("row")).toHaveLength(4);
    // badge text on the parked and the open-items rows only
    const badges = screen.getAllByText("Needs you", { selector: "span" });
    expect(badges).toHaveLength(2);
    expect(within(screen.getByRole("row", { name: /PARK-1/ })).getByText("Needs you", { selector: "span" })).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /IDLE-1/ })).queryByText("Needs you", { selector: "span" })).toBeNull();
    // missing tokens and cost show a dash; link goes to the ticket page
    expect(within(screen.getByRole("row", { name: /OPEN-1/ })).getAllByText("-").length).toBeGreaterThanOrEqual(3);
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
    expect(screen.getByText("No Mason tickets")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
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
    expect(screen.getByText("1 skipped")).toBeInTheDocument();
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
    expect(screen.queryByText("No Mason tickets")).toBeNull();
  });

  it("refresh button calls the hook refresh once", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });
});
