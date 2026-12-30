import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonTicket } from "@devdigest/shared/contracts/mason";
import masonTicket from "../../../../../../../messages/en/masonTicket.json";
import masonCommon from "../../../../../../../messages/en/masonCommon.json";
import { ApiError } from "@/lib/api";

const h = vi.hoisted(() => ({ q: {} as Record<string, unknown>, refresh: vi.fn() }));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/mason-ticket-actions", () => ({ TicketActions: () => null }));
vi.mock("@/lib/hooks/mason", () => ({ useMasonTicket: () => h.q, useMasonRuns: () => ({ data: { writesEnabled: true, jobs: [] } }), useTestMason: () => ({ mutate: vi.fn(), isPending: false, isError: false }), useMasonBoard: () => ({ data: { tickets: [{ key: "ABC-1", title: "The Jira title" }], skipped: [] } }) }));
vi.mock("@/components/mason-decision", async () => ({ MasonButtonsOffNote: () => null, MasonDecisionBar: () => null, MasonRunPanel: () => null, useMasonLabel: (await import("@/components/mason-decision/useMasonLabel")).useMasonLabel, ItemText: (await import("@/components/mason-decision/ItemText")).ItemText }));

import { MasonTicketView } from "./MasonTicketView";

vi.mock("@/components/translate", () => ({ Translate: () => null }));

const XSS = "<img src=x onerror=alert(1)>";

const TICKET: MasonTicket = {
  schema: "explain.v1",
  key: "ABC-1",
  kind: "feature",
  route: "full",
  stage: "build",
  stages: ["refine", "plan", "build", "review"],
  park: "waiting for owner",
  children: [
    { id: "c1", repo: "org/api", title: "Add endpoint", status: "open", pr: 42, dependsOn: [] },
    { id: "c2", repo: "org/web", title: XSS, status: "blocked", pr: null, dependsOn: ["c1"] },
  ],
  open: [
    { id: "q-1", kind: "question", child: "c1", title: XSS, createdAt: "2026-12-19T10:00:00Z", files: ["src/a.ts"], choices: ["yes", "no"], depth: "deep" },
  ],
  decidedNotHandled: ["d-7"],
  tokens: { input: 111, output: 222, cacheRead: 333, cacheWrite: 444 },
  traps: [{ code: "T1", say: XSS, fix: "do the fix" }],
  next: { command: "flow-engine build 'ABC-1'", paid: true, why: "Builds the child" },
};

function setup(ticketKey = "ABC-1") {
  render(
    <NextIntlClientProvider locale="en" messages={{ masonTicket, masonCommon }}>
      <MasonTicketView ticketKey={ticketKey} />
    </NextIntlClientProvider>,
  );
}

const base = { data: undefined, error: null, isError: false, isFetching: false, dataUpdatedAt: 0, fetchStatus: "idle", refresh: h.refresh };

beforeEach(() => {
  h.q = { ...base, data: TICKET };
});
afterEach(cleanup);

describe("MasonTicketView", () => {
  it("renders every field as plain text and has no state-changing button", () => {
    setup();
    // the Jira title comes from the board
    expect(screen.getByText("The Jira title")).toBeInTheDocument();
    // header, stage trail with the current stage marked by text and aria-current
    expect(screen.getByRole("heading", { name: "Ticket ABC-1" })).toBeInTheDocument();
    const trail = within(screen.getByRole("region", { name: "Stages" })).getAllByRole("listitem");
    // only "build" is the current step, also named for screen readers
    expect(trail.map((li) => li.getAttribute("aria-current"))).toEqual([null, null, "step", null]);
    expect(trail[2]).toHaveTextContent("build (now)");
    // stages before it read as done (for screen readers too), the one after it does not
    expect(trail[0]).toHaveTextContent("refine (done)");
    expect(trail[1]).toHaveTextContent("plan (done)");
    expect(trail[3]).toHaveTextContent("review");
    expect(trail[3]).not.toHaveTextContent("(done)");
    expect(screen.getByText("waiting for owner")).toBeInTheDocument();
    // children table incl. PR number and "-" when no PR
    const rows = screen.getAllByRole("row");
    expect(within(rows[1]!).getByText("#42")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("c1")).toBeInTheDocument();
    // open item, decided, tokens, trap
    expect(screen.getByText(/src\/a\.ts/)).toBeInTheDocument();
    expect(screen.getByText(/yes \| no/)).toBeInTheDocument();
    expect(screen.getByText(/d-7/)).toBeInTheDocument();
    expect(screen.getByText("Cache write: 444")).toBeInTheDocument();
    expect(screen.getByText("Fix: do the fix")).toBeInTheDocument();
    // untrusted text stays text: no img element
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getAllByText(XSS).length).toBe(3);
        // next step: paid label, command in <code>, why
    expect(screen.getByText("Paid step")).toBeInTheDocument();
    expect(screen.getByText("flow-engine build 'ABC-1'").tagName).toBe("CODE");
    expect(screen.getByText("Builds the child")).toBeInTheDocument();
    // only Refresh and Copy buttons
    expect(screen.queryByRole("button", { name: /approve|run|reject/i })).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Refresh", "Copy command"]);
    expect(screen.getByRole("link", { name: "Back to the board" })).toHaveAttribute("href", "/mason");
  });

  it("adds a Test section only for a child that has `test`", () => {
    setup();
    // an engine without `test` changes nothing
    expect(screen.queryByRole("region", { name: /^Test/ })).toBeNull();
    cleanup();
    h.q = { ...base, data: { ...TICKET, children: [{ ...TICKET.children[0]!, test: { available: true } }, TICKET.children[1]!] } };
    setup();
    // two children: the title says which one is tested
    const section = screen.getByRole("region", { name: "Test: org/api (c1)" });
    expect(within(section).getByRole("button", { name: "Test on TST" })).toBeInTheDocument();
    expect(screen.getAllByRole("region", { name: /^Test/ })).toHaveLength(1);
  });

  it("says calmly that Mason works, and keeps the other warnings", () => {
    h.q = { ...base, data: { ...TICKET, traps: [{ code: "LOCKED", say: "Another flow-engine process is working" }, ...TICKET.traps] } };
    setup();
    expect(screen.getByRole("status")).toHaveTextContent("Mason is working");
    expect(screen.getByText("You do not need to do anything now.")).toBeInTheDocument();
    // his own lock is no warning; a real one stays
    expect(screen.queryByText(/Another flow-engine process/)).toBeNull();
    expect(screen.getByText("Fix: do the fix")).toBeInTheDocument();
  });

  it("marks nothing as done or current when the stage is not in the stage list", () => {
    h.q = { ...base, data: { ...TICKET, stage: "parked-unknown" } };
    setup();
    const trail = within(screen.getByRole("region", { name: "Stages" })).getAllByRole("listitem");
    // an unknown current stage: no row is current and no row reads as done
    expect(trail.every((li) => li.getAttribute("aria-current") === null)).toBe(true);
    expect(trail.some((li) => li.textContent?.includes("(done)"))).toBe(false);
  });

  it("copies the command, shows the free label and the no-next text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    h.q = { ...base, data: { ...TICKET, next: { command: "flow-engine status", paid: false, why: "w" } } };
    setup();
    expect(screen.getByText("Free step")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
    // the exact command text goes to the clipboard
    expect(writeText).toHaveBeenCalledWith("flow-engine status");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
    cleanup();
    h.q = { ...base, data: { ...TICKET, next: null } };
    setup();
    expect(screen.getByText("No next step.")).toBeInTheDocument();
  });

  it("shows not found without retry, and MasonErrorState for other errors", () => {
    const err404 = new ApiError("x", 404, "not_found");
    h.q = { ...base, data: undefined, error: err404, isError: true };
    setup();
    expect(screen.getByText("Ticket not found")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    cleanup();
    h.q = { ...base, data: undefined, error: new ApiError("x", 503, "MASON_BUSY"), isError: true };
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent(/Another run holds the ticket/);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("hides the loaded ticket when a background poll fails (AC-14)", () => {
    h.q = { ...base, data: TICKET, error: new ApiError("x", 503, "MASON_BUSY"), isError: true };
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent(/Another run holds the ticket/);
    expect(screen.queryByRole("heading", { name: "Ticket ABC-1" })).toBeNull();
    expect(screen.queryByText("waiting for owner")).toBeNull();
    expect(screen.queryByText("Cache write: 444")).toBeNull();
  });
});
