import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const get = vi.fn();
const post = vi.fn();
vi.mock("../api", async (orig) => ({
  ...(await orig<typeof import("../api")>()),
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));
const notifyError = vi.fn();
vi.mock("../toast", () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  notify: { error: (...a: unknown[]) => notifyError(...a) },
}));
vi.mock("../repo-context", () => ({
  RepoProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { ApiError } from "../api";
import { Providers } from "../providers";
import { masonKeys, useMasonBoard, useMasonEpicBoard, useMasonInboxCount, useMasonNotStarted, useMasonTicket, useMasonTicketAction } from "./mason";

const board = { tickets: [], skipped: [] };

function setup() {
  const qc = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

beforeEach(() => {
  get.mockReset();
  notifyError.mockReset();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("useMasonInboxCount", () => {
  it("asks once and stays silent where Mason is not installed, also after a page change", async () => {
    get.mockRejectedValue(new ApiError("no Mason", 503, "MASON_NOT_INSTALLED"));
    const { wrapper } = setup();
    const first = renderHook(() => useMasonInboxCount(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    first.unmount();
    const { result } = renderHook(() => useMasonInboxCount(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    // expected: one request for the whole session, and no badge
    expect(get).toHaveBeenCalledTimes(1);
    expect(result.current).toBeUndefined();
  });
});

describe("useMasonBoard", () => {
  it("fetches once on mount and polls again after 30 s", async () => {
    get.mockResolvedValue(board);
    const { wrapper } = setup();
    renderHook(() => useMasonBoard(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    // expected: one request on mount, to the board route
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("/mason/board");
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    // expected: the 30 s tick adds a second request
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("keeps one request in flight on an interval tick and on refresh()", async () => {
    get.mockReturnValue(new Promise(() => {})); // never resolves
    const { wrapper } = setup();
    const { result } = renderHook(() => useMasonBoard(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    // expected: the tick did not start a second request
    expect(get).toHaveBeenCalledTimes(1);
    await act(async () => {
      void result.current.refresh();
      await vi.advanceTimersByTimeAsync(0);
    });
    // expected: refresh() did not cancel and restart the pending request
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("exposes an ApiError, does not retry and stops polling in the error state", async () => {
    const err = new ApiError("boom", 502, "MASON_TIMEOUT");
    get.mockRejectedValue(err);
    const { wrapper } = setup();
    const { result } = renderHook(() => useMasonBoard(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    // expected: the error is exposed as is, after one request only
    expect(result.current.error).toBe(err);
    expect(get).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(90_000));
    // expected: no polling while in error
    expect(get).toHaveBeenCalledTimes(1);
  });
});

describe("useMasonTicket", () => {
  it("makes no request for a key that does not match the key pattern", async () => {
    const { wrapper } = setup();
    renderHook(() => useMasonTicket("abc"), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    // expected: disabled query, no request
    expect(get).not.toHaveBeenCalled();
  });

  it("requests a valid key under its own cache key", async () => {
    get.mockResolvedValue({});
    const { wrapper, qc } = setup();
    renderHook(() => useMasonTicket("ABC-1"), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    // expected: one request to the ticket route; data sits under ["mason","ticket",key]
    expect(get).toHaveBeenCalledWith("/mason/tickets/ABC-1");
    expect(qc.getQueryData(masonKeys.ticket("ABC-1"))).toEqual({});
  });
});

describe("useMasonEpicBoard", () => {
  it("makes no request for a bad key, one request for a good key under ['mason','epic',key]", async () => {
    get.mockResolvedValue({});
    const { wrapper, qc } = setup();
    renderHook(() => useMasonEpicBoard("abc"), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(get).not.toHaveBeenCalled();
    renderHook(() => useMasonEpicBoard("ABC-100"), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(get).toHaveBeenCalledWith("/mason/epics/ABC-100");
    expect(qc.getQueryData(masonKeys.epic("ABC-100"))).toEqual({});
  });
});

describe("global QueryCache.onError", () => {
  it("does not toast a failing mason query (silentError)", async () => {
    get.mockRejectedValue(new ApiError("down", 500, "MASON_CLI_ERROR"));
    function Probe() {
      useMasonBoard();
      return null;
    }
    render(
      <Providers>
        <Probe />
      </Providers>,
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    // expected: the request failed with a 5xx, yet no toast
    expect(get).toHaveBeenCalledTimes(1);
    expect(notifyError).not.toHaveBeenCalled();
  });
});

describe("ticket actions", () => {
  it("polls fast while a started ticket has no row, and every 5 s after", async () => {
    get.mockResolvedValue(board);
    const { qc, wrapper } = setup();
    qc.setQueryData(masonKeys.runs, { writesEnabled: true, jobs: [{ key: "NEW-1", state: "running" }] });
    renderHook(() => useMasonBoard(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    get.mockResolvedValue({ tickets: [{ key: "NEW-1" }], skipped: [] });
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(get).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    // the row is there: no more 2 s poll
    expect(get).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    // Mason still works: every 5 s
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("polls every 5 s while a ticket works", async () => {
    get.mockResolvedValue({ tickets: [{ key: "ABC-1", workingSince: "2026-12-29T10:00:00Z" }], skipped: [] });
    const { wrapper } = setup();
    renderHook(() => useMasonBoard(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    get.mockResolvedValue({ tickets: [{ key: "ABC-1" }], skipped: [] });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(get).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    // nothing works any more: back to the 30 s poll
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("polls every 5 s from the start of a run, before the step shows up", async () => {
    get.mockResolvedValue({ tickets: [{ key: "ABC-1" }], skipped: [] });
    const { wrapper, qc } = setup();
    qc.setQueryData(masonKeys.runs, { writesEnabled: true, jobs: [{ key: "ABC-1", state: "running" }] });
    renderHook(() => useMasonBoard(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["ABC-1", 2],
    ["ABC-2", 1],
  ])("while ABC-1 works, the page of %s reads %i times in 5 s", async (key, reads) => {
    get.mockResolvedValue({ key });
    const { wrapper, qc } = setup();
    qc.setQueryData(masonKeys.board, { tickets: [{ key: "ABC-1", workingSince: "2026-12-29T10:00:00Z" }], skipped: [] });
    renderHook(() => useMasonTicket(key), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    // only the ticket that works is read faster
    expect(get).toHaveBeenCalledTimes(reads);
  });

  it("remembers a reset ticket whose run did not start, until the next action", async () => {
    const { wrapper } = setup();
    const done = vi.fn();
    const { result } = renderHook(() => ({ action: useMasonTicketAction(done), notStarted: useMasonNotStarted() }), { wrapper });
    const go = (action: "restart" | "start") =>
      act(async () => {
        result.current.action.mutate({ key: "ABC-1", action });
        await vi.advanceTimersByTimeAsync(0);
      });
    post.mockResolvedValue({ job: null, notStarted: "run_error" });
    await go("restart");
    expect(result.current.notStarted).toEqual({ key: "ABC-1", action: "restart", why: "run_error" });
    expect(done).toHaveBeenCalledTimes(1);
    post.mockResolvedValue({ job: {}, notStarted: null });
    await go("start");
    expect(result.current.notStarted).toBeNull();
  });
});
