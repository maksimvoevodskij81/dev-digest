import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import masonCommon from "../../../messages/en/masonCommon.json";

const h = vi.hoisted(() => ({ board: {} as object, runs: {} as object, mutate: vi.fn(), go: vi.fn(), done: undefined as (() => void) | undefined }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.go }) }));
vi.mock("@/lib/hooks/mason", () => ({
  useMasonBoard: () => ({ data: h.board }),
  useMasonRuns: () => ({ data: h.runs }),
  useMasonTicketAction: (onDone?: () => void) => ((h.done = onDone ?? h.done), { mutate: h.mutate, reset: vi.fn(), isPending: false, isError: false }),
}));

import { TicketActions } from "./TicketActions";

const setup = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ masonCommon }}>
      <TicketActions ticketKey="ABC-1" />
    </NextIntlClientProvider>,
  );
const row = (over: object = {}) => ({ key: "ABC-1", stage: "refine", canRestart: true, ...over });

beforeEach(() => {
  h.mutate = vi.fn();
  h.go = vi.fn();
  h.runs = { writesEnabled: true, jobs: [] };
  h.board = { tickets: [row()], skipped: [], closed: [] };
});
afterEach(cleanup);

describe("TicketActions", () => {
  it("archives at once and starts over only after a yes, then opens the board", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(h.mutate).toHaveBeenLastCalledWith({ key: "ABC-1", action: "archive" });
    fireEvent.click(screen.getByRole("button", { name: "Start ABC-1 over" }));
    expect(h.mutate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(h.mutate).toHaveBeenLastCalledWith({ key: "ABC-1", action: "restart" });
    act(() => h.done!());
    // the new start has no page yet
    expect(h.go).toHaveBeenCalledWith("/mason");
  });

  it("takes the focus into the question, so Esc closes it", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Start ABC-1 over" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(h.mutate).not.toHaveBeenCalled();
  });

  it("offers Restore for an archived ticket", () => {
    h.board = { tickets: [], skipped: [], closed: [row()] };
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(h.mutate).toHaveBeenLastCalledWith({ key: "ABC-1", action: "restore" });
  });

  it.each([
    ["finished ticket", () => { h.board = { tickets: [row({ stage: "done" })], skipped: [], closed: [] }; }],
    ["buttons turned off", () => { h.runs = { writesEnabled: false, jobs: [] }; }],
    ["old engine", () => { h.board = { tickets: [row()], skipped: [] }; }],
  ])("shows nothing: %s", (_name, make) => {
    make();
    setup();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("has no Start over once there is code, and waits while the ticket runs", () => {
    h.board = { tickets: [row({ canRestart: false })], skipped: [], closed: [] };
    h.runs = { writesEnabled: true, jobs: [{ key: "ABC-1", state: "running" }] };
    setup();
    expect(screen.queryByRole("button", { name: "Start ABC-1 over" })).toBeNull();
    expect(screen.getByRole("button", { name: "Archive" })).toBeDisabled();
  });
});
