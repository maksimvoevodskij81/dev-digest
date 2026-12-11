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
  currentBatchPollMs,
  evalBatchIdFromError,
  terminalTransitions,
  useActiveEvalRuns,
  useConfirmRunAll,
  useCurrentEvalBatch,
  useEvalCases,
  useEvalEstimate,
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

  it("estimate query string", async () => {
    get.mockResolvedValue({ executions: 4 });
    const { wrapper } = setup();
    renderHook(
      () => useEvalEstimate("skill", "s1", { trials: 2, case_ids: ["c1", "c2"], host_agent_id: "h1" }, true),
      { wrapper },
    );
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith("/skills/s1/eval-estimate?trials=2&case_ids=c1%2Cc2&host_agent_id=h1"),
    );
    // disabled: no request
    get.mockClear();
    renderHook(() => useEvalEstimate("agent", "a1", { trials: 1 }, false), { wrapper });
    await new Promise((r) => setTimeout(r, 20));
    expect(get).not.toHaveBeenCalled();
  });

  it("confirm invalidates dashboard, batch and queued owners' overview", async () => {
    post.mockResolvedValue({
      batch_id: "b1",
      rows: [
        { owner_kind: "agent", owner_id: "a1", owner_name: "A", outcome: "queued", run_id: "r1", reason: null, message: null },
        { owner_kind: "skill", owner_id: "s1", owner_name: "S", outcome: "skipped", run_id: null, reason: "run_active", message: null },
      ],
    });
    const { wrapper, keys } = setup();
    const { result } = renderHook(() => useConfirmRunAll(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });
    expect(post).toHaveBeenCalledWith("/eval-run-all", { confirm: true });
    const k = keys();
    expect(k).toContain(JSON.stringify(["eval", "local", "dashboard"]));
    expect(k).toContain(JSON.stringify(["eval", "local", "active"]));
    expect(k).toContain(JSON.stringify(["eval", "local", "batch", "current"]));
    expect(k).toContain(JSON.stringify(["eval", "local", "overview", "agent", "a1"]));
    expect(k).toContain(JSON.stringify(["eval", "local", "cases", "agent", "a1"]));
    // skipped owner is not refreshed
    expect(k).not.toContain(JSON.stringify(["eval", "local", "overview", "skill", "s1"]));
  });

  it("409 exposes batch_id", async () => {
    post.mockRejectedValue(new ApiError("A batch is running", 409, "batch_active", { batch_id: "b7" }));
    const { wrapper } = setup();
    const { result } = renderHook(() => useConfirmRunAll(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync().catch(() => {});
    });
    await waitFor(() => expect(result.current.error?.code).toBe("batch_active"));
    expect(evalBatchIdFromError(result.current.error)).toBe("b7");
  });

  const batch = (active: boolean, status: string, id = "b1") => ({
    batch_id: id,
    status: active ? "active" : "done",
    active,
    started_at: "t",
    finished_at: null,
    max_executions: 500,
    total_executions: 2,
    items: [],
    runs: [{ id: "r1", owner_kind: "skill", owner_id: "s1", status }],
  });

  it("empty -> active discovery without remount", async () => {
    get.mockResolvedValueOnce([]).mockResolvedValue([batch(true, "running")]);
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useCurrentEvalBatch(), { wrapper });
    await waitFor(() => expect(result.current.data).toBeNull());
    expect(get).toHaveBeenCalledWith("/eval-batches/current");
    expect(currentBatchPollMs(result.current.data as never)).toBe(5_000);
    // another tab started a batch: the next poll finds it, same mounted hook
    await act(async () => {
      await qc.refetchQueries({ queryKey: evalKeys.currentBatch });
    });
    await waitFor(() => expect(result.current.data?.active).toBe(true));
    expect(currentBatchPollMs(result.current.data)).toBe(2_000);
  });

  it("run turning done invalidates its owner overview + history", async () => {
    get.mockResolvedValueOnce([batch(true, "running")]).mockResolvedValue([batch(false, "done")]);
    const { qc, wrapper, keys } = setup();
    const { result } = renderHook(() => useCurrentEvalBatch(), { wrapper });
    await waitFor(() => expect(result.current.data?.active).toBe(true));
    expect(keys()).toHaveLength(0);
    await act(async () => {
      await qc.refetchQueries({ queryKey: evalKeys.currentBatch });
    });
    await waitFor(() => {
      const k = keys();
      expect(k).toContain(JSON.stringify(["eval", "local", "overview", "skill", "s1"]));
      expect(k).toContain(JSON.stringify(["eval", "local", "case"]));
      expect(k).toContain(JSON.stringify(["eval", "local", "run", "r1"]));
      expect(k).toContain(JSON.stringify(["eval", "local", "dashboard"]));
    });
  });

  it("terminalTransitions ignores first load, other batch and already-terminal runs", () => {
    const a = batch(true, "running") as never;
    const b = batch(false, "done") as never;
    expect(terminalTransitions(undefined, b)).toEqual([]);
    expect(terminalTransitions(a, batch(false, "done", "other") as never)).toEqual([]);
    expect(terminalTransitions(b, b)).toEqual([]);
    expect(terminalTransitions(a, b)).toEqual([{ owner_kind: "skill", owner_id: "s1", run_id: "r1" }]);
  });

  it("start sends estimate with executions", async () => {
    post.mockResolvedValue({ id: "r1" });
    const { wrapper } = setup();
    const { result } = renderHook(() => useStartEvalRun("skill", "s1"), { wrapper });
    const input = { trials: 2, estimate: { cost_usd: 0.01, duration_ms: 5000, executions: 16 } };
    await act(async () => {
      await result.current.mutateAsync(input);
    });
    expect(post).toHaveBeenCalledWith("/skills/s1/eval-runs", input);
  });
});
