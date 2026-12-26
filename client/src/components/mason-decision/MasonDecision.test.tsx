import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonRunJob } from "@devdigest/shared/contracts/mason";
import masonCommon from "../../../messages/en/masonCommon.json";

const h = vi.hoisted(() => ({ traps: [] as object[], runs: {} as object, decide: {} as Record<string, unknown>, cancel: vi.fn(), error: vi.fn(), notStarted: (_: string) => {} }));
vi.mock("@/lib/hooks/mason", () => ({
  useMasonTicket: () => ({ data: { traps: h.traps, next: null } }),
  useMasonRuns: () => ({ data: h.runs }),
  useDecideMason: (_key: string, onNotStarted: (why: string) => void) => {
    h.notStarted = onNotStarted;
    return h.decide;
  },
  useRefreshWhenRunEnds: () => {},
  useCancelMasonRun: () => ({ mutate: h.cancel, isPending: false }),
}));
vi.mock("@/lib/toast", () => ({ notify: { error: h.error } }));

import { MasonDecisionBar, MasonRunPanel } from "./index";

const job = (over: Partial<MasonRunJob> = {}): MasonRunJob => ({ jobId: "j", key: "ABC-1", state: "running", exitCode: null, tail: "", startedAt: "x", ...over });
const show = (ui: React.ReactNode) =>
  render(<NextIntlClientProvider locale="en" messages={{ masonCommon }}>{ui}</NextIntlClientProvider>);
const bar = (choices = ["approve", "reject"]) => show(<MasonDecisionBar ticketKey="ABC-1" item={{ id: "ABC-1-2", title: "Push it?", choices }} />);

beforeEach(() => {
  h.traps = [];
  h.runs = { writesEnabled: true, jobs: [] };
  h.decide = { mutate: vi.fn(), isPending: false };
  h.cancel.mockClear();
  h.error.mockClear();
});
afterEach(cleanup);

describe("MasonDecisionBar", () => {
  it("one click sends the decision with the title the owner saw", () => {
    bar();
    fireEvent.click(screen.getByRole("button", { name: "Reject ABC-1-2" }));
    // expected: reject of exactly this item, no close confirmation
    expect((h.decide.mutate as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toEqual({ itemId: "ABC-1-2", reject: true, title: "Push it?", confirmClose: false });
    // expected: the page says before the click that a run follows and can cost money
    expect(screen.getByText(/can cost money/)).toBeTruthy();
  });

  it("asks twice when the run may close the ticket", () => {
    h.traps = [{ code: "RUN_CLOSES_TICKET", say: "A run may close the ticket" }];
    bar();
    fireEvent.click(screen.getByRole("button", { name: "Approve ABC-1-2" }));
    // expected: the first click only warns
    expect(h.decide.mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("may close ABC-1");
    // expected: the first button in the row is now Cancel and focus is on the warning, so a double click or Enter is safe
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Approve, the ticket may close"]);
    expect(document.activeElement).toBe(screen.getByRole("alert"));
    fireEvent.click(screen.getByRole("button", { name: "Approve, the ticket may close" }));
    // expected: the second button sends the confirmation
    expect((h.decide.mutate as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toMatchObject({ confirmClose: true });
  });

  it("disables the buttons while the ticket runs, and hides them when the switch is off", () => {
    h.runs = { writesEnabled: true, jobs: [job()] };
    bar();
    // expected: no second action on a running ticket
    expect((screen.getByRole("button", { name: "Approve ABC-1-2" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    h.runs = { writesEnabled: false, jobs: [] };
    bar();
    // expected: no buttons at all
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows other choices as a command, never as a button", () => {
    bar(["approve", "reject-note"]);
    // expected: only Approve is a button, the note needs the terminal
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByText(/approve ABC-1-2 --reject --note/)).toBeTruthy();
  });

  it("says when the decision is saved but no run was started", () => {
    bar();
    h.notStarted("closes_ticket");
    // expected: a visible message with the ticket
    expect(h.error.mock.calls[0]![0]).toContain("ABC-1 was not run");
  });
});

describe("MasonRunPanel", () => {
  it("shows the output and can stop a running ticket", () => {
    h.runs = { writesEnabled: true, jobs: [job(), job({ jobId: "k", key: "XYZ-9", state: "failed", exitCode: 3, tail: "<b>locked</b>" })] };
    show(<MasonRunPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    // expected: only the running ticket has Stop
    expect(h.cancel).toHaveBeenCalledWith("ABC-1");
    // expected: the output is text, not HTML, with the exit code
    expect(screen.getByText("<b>locked</b>")).toBeTruthy();
    expect(screen.getByText("exit code 3")).toBeTruthy();
    cleanup();
    show(<MasonRunPanel ticketKey="ABC-1" />);
    // expected: the ticket page shows only its own run
    expect(screen.queryByText(/XYZ-9/)).toBeNull();
  });
});
