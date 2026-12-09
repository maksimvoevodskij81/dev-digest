import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const post = vi.fn();
const get = vi.fn();
vi.mock("../api", async (orig) => ({
  ...(await orig<typeof import("../api")>()),
  api: { post: (...a: unknown[]) => post(...a), get: (...a: unknown[]) => get(...a) },
}));

import { ApiError } from "../api";
import {
  WORKSPACE_KEY,
  evalErrorCode,
  evalKeys,
  useActiveEvalRuns,
  useEvalCases,
  usePromoteEvalRun,
  useStartEvalRun,
} from "./eval";

const run = (id: string, owner_id = "agent-1") => ({ id, owner_kind: "agent", owner_id, status: "running" });

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const keys = () => invalidate.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown[] }).queryKey));
  return { qc, wrapper, keys };
}

describe("eval hooks", () => {
  beforeEach(() => {
    post.mockReset();
    get.mockReset();
  });

  it('keys start with ["eval", "local"]', async () => {
    expect(WORKSPACE_KEY).toBe("local");
    get.mockResolvedValue([]);
    const { qc, wrapper } = setup();
    renderHook(() => useEvalCases("agent", "a1"), { wrapper });
    await waitFor(() => expect(get).toHaveBeenCalledWith("/agents/a1/eval-cases"));
    // every cached eval query key starts with the shared prefix
    const all = qc.getQueryCache().getAll().map((q) => q.queryKey);
    expect(all.length).toBeGreaterThan(0);
    for (const k of all) expect(k.slice(0, 2)).toEqual(["eval", "local"]);
    expect(evalKeys.all).toEqual(["eval", "local"]);
    expect(evalKeys.dashboard.slice(0, 2)).toEqual(["eval", "local"]);
  });

  it("start error exposes code missing_api_key", async () => {
    post.mockRejectedValue(new ApiError("Add a key in Settings", 422, "missing_api_key"));
    const { wrapper } = setup();
    const { result } = renderHook(() => useStartEvalRun("agent", "a1"), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ trials: 1 }).catch(() => {});
    });
    expect(post).toHaveBeenCalledWith("/agents/a1/eval-runs", { trials: 1 });
    await waitFor(() => expect(result.current.error?.code).toBe("missing_api_key"));
    expect(evalErrorCode(result.current.error)).toBe("missing_api_key");
  });

  it("active poll stops when empty and invalidates cases + overview of the finished owner", async () => {
    get.mockResolvedValueOnce([run("r1", "agent-7")]).mockResolvedValue([]);
    const { qc, wrapper, keys } = setup();
    const { result } = renderHook(() => useActiveEvalRuns(), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(keys()).toHaveLength(0);

    // the run finished: next poll returns an empty list
    await act(async () => {
      await qc.refetchQueries({ queryKey: evalKeys.active });
    });
    await waitFor(() => expect(result.current.data).toEqual([]));
    await waitFor(() => {
      const k = keys();
      expect(k).toContain(JSON.stringify(["eval", "local", "overview", "agent", "agent-7"]));
      expect(k).toContain(JSON.stringify(["eval", "local", "cases", "agent", "agent-7"]));
      expect(k).toContain(JSON.stringify(["eval", "local", "case"]));
      expect(k).toContain(JSON.stringify(["eval", "local", "dashboard"]));
    });

    // empty list: no more polling (refetchInterval is false)
    const calls = get.mock.calls.length;
    await new Promise((r) => setTimeout(r, 2_300));
    expect(get.mock.calls.length).toBe(calls);
  }, 10_000);

  it("promote invalidates the agent", async () => {
    post.mockResolvedValue({ owner_kind: "agent", owner_id: "a9", new_version: 4 });
    const { wrapper, keys } = setup();
    const { result } = renderHook(() => usePromoteEvalRun(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync("run-1");
    });
    expect(post).toHaveBeenCalledWith("/eval-runs/run-1/promote");
    expect(keys()).toContain(JSON.stringify(["agent", "a9"]));
    expect(keys()).toContain(JSON.stringify(["agents"]));
  });
});
