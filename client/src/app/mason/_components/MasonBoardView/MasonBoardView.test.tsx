import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { MasonBoardItem } from "@devdigest/shared/contracts/mason";
import masonBoard from "../../../../../messages/en/masonBoard.json";
import masonCommon from "../../../../../messages/en/masonCommon.json";
import { ApiError } from "@/lib/api";

const h = vi.hoisted(() => ({
  board: {} as Record<string, unknown>,
  refresh: vi.fn(),
  runs: {} as Record<string, unknown>,
  peek: {} as Record<string, unknown>,
  post: vi.fn(),
  notStarted: null as { key: string; action: string; why: string } | null,
}));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/hooks/mason", async () => {
  const { useMutation } = await import("@tanstack/react-query");
  return {
    useMasonBoard: () => h.board,
    useMasonRuns: () => ({ data: h.runs }),
    useMasonPeek: (key: string | null) => (key ? h.peek : { isFetching: false, isError: false }),
    useMasonTicketAction: (onDone?: () => void) => useMutation({ mutationFn: h.post, onSuccess: () => onDone?.() }),
    useMasonNotStarted: () => h.notStarted,
    useCancelMasonRun: () => ({ mutate: vi.fn(), isPending: false }),
    useRefreshWhenRunEnds: () => {},
  };
});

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
      <QueryClientProvider client={new QueryClient()}>
        <MasonBoardView />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.refresh = vi.fn();
  h.runs = { writesEnabled: true, jobs: [] };
  h.notStarted = null;
  h.peek = { isFetching: false, isError: false, data: { key: "NEW-1", title: "Add a field", type: "Story", status: "To Do", board: null } };
  h.post = vi.fn(async () => ({ job: null, notStarted: null }));
  h.board = { ...base, data: { tickets: TICKETS, skipped: [] }, refresh: h.refresh };
});
afterEach(cleanup);

describe("MasonBoardView", () => {
  it("lists tickets, badges the ones that need the owner and filters", () => {
    setup();
    // header cells and one row per ticket (+ header row)
    expect(screen.getAllByRole("columnheader").length).toBe(6);
    expect(screen.getAllByRole("row")).toHaveLength(4);
    // each row says its status in words; a parked one also says why
    expect(within(screen.getByRole("row", { name: /PARK-1/ })).getByText("Parked")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /PARK-1/ })).getByText("waiting for answer")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /OPEN-1/ })).getByText("Needs you")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /IDLE-1/ })).getByText("Working")).toBeInTheDocument();
    // a missing time (old engine) and cost show a dash; link goes to the ticket page
    expect(within(screen.getByRole("row", { name: /OPEN-1/ })).getAllByText("-").length).toBe(2);
    expect(screen.getByRole("link", { name: "IDLE-1" })).toHaveAttribute("href", "/mason/tickets/IDLE-1");
    // filter "Needs you" hides the idle ticket
    const btn = screen.getByRole("button", { name: "Needs you" });
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("link", { name: "IDLE-1" })).toBeNull();
    expect(screen.getByRole("link", { name: "PARK-1" })).toBeInTheDocument();
  });

  it("says whether Mason works on a ticket now, and which step it is", () => {
    const stages = ["intake", "plan", "gate", "done"];
    h.board = {
      ...base,
      data: {
        tickets: [
          item({ key: "RUN-1", stage: "plan", workMs: 60_000, workingSince: new Date().toISOString(), activity: { now: { say: "Writing the plan", since: new Date().toISOString() }, done: [] } }),
          item({ key: "WAIT-1", stage: "plan", workMs: 60_000, activity: { waiting: "GitHub is not ready yet.", done: [] } }),
          item({ key: "STOP-1", stage: "plan", workMs: 60_000 }),
          item({ key: "CI-1", stage: "gate", workMs: 120_000 }),
        ],
        skipped: [],
        stages,
      },
      refresh: h.refresh,
    };
    setup();
    const row = (key: string) => within(screen.getByRole("row", { name: new RegExp(key) }));
    expect(row("RUN-1").getByText("Working")).toBeInTheDocument();
    expect(row("RUN-1").getByText("step 2 of 4")).toBeInTheDocument();
    // the board also says what he does in this step, or what he waits for by himself
    expect(row("RUN-1").getByText("Writing the plan")).toBeInTheDocument();
    expect(row("WAIT-1").getByText("Short pause")).toBeInTheDocument();
    expect(row("WAIT-1").getByText("GitHub is not ready yet.")).toBeInTheDocument();
    expect(row("STOP-1").getByText("Not running")).toBeInTheDocument();
    expect(row("STOP-1").getByText("1m 00s")).toBeInTheDocument();
    expect(row("CI-1").getByText("Waiting for CI or merge")).toBeInTheDocument();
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
  it("a PR in review waits for a colleague, not for the owner", () => {
    h.board = { ...base, data: { tickets: [item({ key: "ABC-9", stage: "gate", openItems: 1, reviewBy: ["Everybody"] })], skipped: [] }, refresh: h.refresh };
    setup();
    expect(screen.getByText("Waiting for review")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Needs you" }));
    // not in the list of what he must do
    expect(screen.queryByText("ABC-9")).toBeNull();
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

describe("MasonBoardView ticket buttons", () => {
  const closed = { key: "OLD-7", title: "An old idea", stage: "refine", note: "x", at: "2026-12-20T10:00:00Z", canRestart: true };
  const withBoard = (over: object = {}) => {
    h.board = { ...base, data: { tickets: [item({ key: "IDLE-1", title: "A title" })], skipped: [], closed: [closed], ...over }, refresh: h.refresh };
  };
  const type = async (text: string) => {
    fireEvent.change(screen.getByLabelText("Jira key or link"), { target: { value: text } });
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
  };

  it("archives at once, then offers Undo with the focus on it", async () => {
    withBoard();
    setup();
    expect(screen.getByText("A title")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Archive IDLE-1" }));
    // no question first: the step can be taken back
    const undo = await screen.findByRole("button", { name: "Undo" });
    expect(h.post.mock.calls[0]![0]).toEqual({ key: "IDLE-1", action: "archive" });
    expect(undo).toHaveFocus();
    fireEvent.click(undo);
    await screen.findByText("IDLE-1 is back on the board.");
    // Undo is gone, so the focus moves to the message, not to the top of the page
    expect(screen.getByText("IDLE-1 is back on the board.").parentElement).toHaveFocus();
    expect(h.post.mock.calls[1]![0]).toEqual({ key: "IDLE-1", action: "restore" });
  });

  it("restores from the archive, and asks before it starts over", async () => {
    withBoard();
    setup();
    fireEvent.click(screen.getByRole("tab", { name: "Archive (1)" }));
    expect(screen.getByRole("button", { name: "Restore OLD-7" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start OLD-7 over" }));
    // the first click only asks: the run costs money
    expect(h.post).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Start over" }));
    // back on Active, where the new run shows
    await waitFor(() => expect(screen.getByRole("tab", { name: "Active (1)" })).toHaveAttribute("aria-selected", "true"));
    expect(h.post.mock.calls[0]![0]).toEqual({ key: "OLD-7", action: "restart" });
  });

  it("starts a new ticket only after its title is shown", async () => {
    withBoard();
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Add ticket" }));
    const start = screen.getByRole("button", { name: "Start" });
    expect(start).toBeDisabled();
    await type("https://acme.example.net/browse/NEW-1");
    expect(screen.getByText("Add a field")).toBeInTheDocument();
    fireEvent.click(start);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.post.mock.calls[0]![0]).toEqual({ key: "NEW-1", action: "start" });
  });

  const inArchive = { isFetching: false, isError: false, data: { key: "OLD-7", title: "An old idea", type: "Bug", status: "To Do", board: "closed" } };

  it("continues an archived ticket from the Add window", async () => {
    withBoard();
    h.peek = inArchive;
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Add ticket" }));
    await type("OLD-7");
    // where it stopped is said before a paid click
    expect(screen.getByText(/This ticket is in the archive/)).toBeInTheDocument();
    expect(screen.getByText(/Mason stopped at: refine, Dec 20, 2026/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Restore and continue" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.post.mock.calls[0]![0]).toEqual({ key: "OLD-7", action: "continue" });
  });

  it("starts an archived ticket over only after a question", async () => {
    withBoard();
    h.peek = inArchive;
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Add ticket" }));
    await type("OLD-7");
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    // the Add window gives way to the question, nothing is sent yet
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Start OLD-7 over?")).toBeInTheDocument();
    expect(h.post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Start over" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.post.mock.calls[0]![0]).toEqual({ key: "OLD-7", action: "restart" });
  });

  it("offers only Continue when the archived ticket has code", async () => {
    withBoard({ closed: [{ ...closed, canRestart: false }] });
    h.peek = inArchive;
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Add ticket" }));
    await type("OLD-7");
    expect(screen.getByRole("button", { name: "Restore and continue" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Start over" })).toBeNull();
    expect(screen.getByText(/it can only continue/)).toBeInTheDocument();
  });

  it("tells when a restored ticket did not run", () => {
    withBoard();
    h.notStarted = { key: "OLD-7", action: "continue", why: "run_error" };
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("OLD-7 is back on the board, but the run did not start. Archive it and add it again to try once more.");
    cleanup();
    h.notStarted = { key: "OLD-7", action: "continue", why: "closes_ticket" };
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("the next run may close the ticket");
  });

  it("does not start a ticket that is on the board, or one Jira does not have", async () => {
    withBoard();
    h.peek = { isFetching: false, isError: false, data: { key: "IDLE-1", title: "A title", type: "Bug", status: "To Do", board: "active" } };
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Add ticket" }));
    await type("IDLE-1");
    expect(screen.getByText(/works on this ticket already/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
    h.peek = { isFetching: false, isError: true, error: new ApiError("x", 404, "not_found") };
    await type("NEW-404");
    expect(screen.getByText(/Jira has no ticket NEW-404/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
  });

  it("shows a started ticket before it has a row", () => {
    withBoard();
    h.runs = { writesEnabled: true, jobs: [{ jobId: "1", key: "NEW-1", state: "running", exitCode: null, tail: "", startedAt: "" }, { jobId: "2", key: "IDLE-1", state: "running", exitCode: null, tail: "", startedAt: "" }] };
    setup();
    expect(screen.getByText("NEW-1 is running")).toBeInTheDocument();
    // a ticket with a row is not repeated, and cannot be archived while it runs
    expect(screen.queryByText("IDLE-1 is running")).toBeNull();
    expect(screen.getByRole("button", { name: "Archive IDLE-1" })).toBeDisabled();
  });

  it.each([
    ["the buttons are off", () => { withBoard(); h.runs = { writesEnabled: false, jobs: [] }; }],
    ["the engine is old", () => withBoard({ closed: undefined })],
  ])("has no ticket buttons when %s", (_name, make) => {
    make();
    setup();
    expect(screen.queryByRole("button", { name: "Add ticket" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Archive IDLE-1/ })).toBeNull();
  });

  it("drops the archive message when the same ticket starts over, and says when a run could not start", async () => {
    withBoard({ closed: [{ ...closed, key: "IDLE-1" }] });
    h.notStarted = { key: "GONE-1", action: "restart", why: "run_error" };
    setup();
    expect(screen.getByText(/GONE-1 is reset, but the run could not start/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Archive IDLE-1" }));
    await screen.findByRole("button", { name: "Undo" });
    fireEvent.click(screen.getByRole("tab", { name: /Archive/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start IDLE-1 over" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Start over" }));
    // "in the archive" with Undo would be false now
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
  });

  it("does not bring back the finished run of an archived ticket", () => {
    withBoard();
    h.runs = { writesEnabled: true, jobs: [{ jobId: "1", key: "OLD-7", state: "finished", exitCode: 0, tail: "waits", startedAt: "" }] };
    setup();
    expect(screen.queryByText("OLD-7: run finished")).toBeNull();
  });

  it("shows why a run of a ticket with a row failed", () => {
    withBoard();
    h.runs = { writesEnabled: true, jobs: [{ jobId: "1", key: "IDLE-1", state: "failed", exitCode: 3, tail: "another process has the lock", startedAt: "" }] };
    setup();
    expect(screen.getByText(/another process has the lock/)).toBeInTheDocument();
  });
});
