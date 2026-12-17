import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import {
  useStartMultiReview,
  useMultiRun,
  useMultiRunFindings,
  useRunEstimate,
} from "./multi-agent";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

afterEach(() => vi.unstubAllGlobals());

describe("multi-agent hooks", () => {
  it("start posts exactly {agent_ids} to /pulls/p1/review and invalidates PR keys", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ run_ids: ["r1"], multi_run_id: "m1" }));
    vi.stubGlobal("fetch", fetchMock);
    const { qc, wrapper } = setup();
    const invalidate = vi.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const { result } = renderHook(() => useStartMultiReview(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ prId: "p1", agentIds: ["a", "b"] });
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/pulls\/p1\/review$/);
    expect(JSON.parse(init.body)).toEqual({ agent_ids: ["a", "b"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["pr-runs", "p1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["pr-active-runs", "p1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["multi-run-latest", "p1"] });
  });

  it("multi-run polls while running and stops when done", async () => {
    // 3 s interval: use fake timers only for the clock, not for promises.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const run = (status: string) => json({ id: "m1", pr_id: "p1", ran_at: "", status, runs: [] });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(run("running"))
      .mockResolvedValue(run("done"));
    vi.stubGlobal("fetch", fetchMock);
    const { wrapper } = setup();
    const { result } = renderHook(() => useMultiRun("m1"), { wrapper });
    await waitFor(() => expect(result.current.data?.status).toBe("running"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    await waitFor(() => expect(result.current.data?.status).toBe("done"));
    const calls = fetchMock.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(fetchMock.mock.calls.length).toBe(calls);
    vi.useRealTimers();
  });

  it("findings key starts with [reviews, p1]", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ findings: [], groups: [] })));
    const { qc, wrapper } = setup();
    renderHook(() => useMultiRunFindings("m1", "p1"), { wrapper });
    await waitFor(() => expect(qc.getQueryCache().getAll().length).toBe(1));
    expect(qc.getQueryCache().getAll()[0]!.queryKey.slice(0, 2)).toEqual(["reviews", "p1"]);
  });

  it("estimate is disabled for no agents and keeps selection order otherwise", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ agents: [], total: {} }));
    vi.stubGlobal("fetch", fetchMock);
    const { wrapper } = setup();
    renderHook(() => useRunEstimate([]), { wrapper });
    expect(fetchMock).not.toHaveBeenCalled();
    renderHook(() => useRunEstimate(["b", "a"]), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/estimate\?agent_ids=b,a$/);
  });
});
