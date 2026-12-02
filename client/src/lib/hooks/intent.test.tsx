import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrIntentRecord } from "@devdigest/shared";

const get = vi.fn();
const post = vi.fn();
vi.mock("../api", () => ({
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));

import { intentKeys, useIntent, useRecomputeIntent } from "./intent";

const rec = (intent: string): PrIntentRecord => ({
  pr_id: "p1",
  intent,
  in_scope: ["a"],
  out_of_scope: ["b"],
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

describe("intent hooks", () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
  });

  it("useIntent GETs /pulls/:id/intent and caches under intentKeys.detail", async () => {
    get.mockResolvedValue(rec("first"));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useIntent("p1"), { wrapper });
    await waitFor(() => expect(result.current.data?.intent).toBe("first"));
    // protects the endpoint path
    expect(get).toHaveBeenCalledWith("/pulls/p1/intent");
    // protects the query key contract used by the recompute write
    expect(qc.getQueryData(intentKeys.detail("p1"))).toEqual(rec("first"));
    expect(intentKeys.detail("p1")).toEqual(["intent", "p1"]);
  });

  it("useIntent does not fetch without a prId", () => {
    const { wrapper } = setup();
    renderHook(() => useIntent(null), { wrapper });
    // disabled query must not hit the API
    expect(get).not.toHaveBeenCalled();
  });

  it("useRecomputeIntent POSTs recompute and replaces the cached record", async () => {
    get.mockResolvedValue(rec("old"));
    post.mockResolvedValue(rec("new"));
    const { qc, wrapper } = setup();
    const { result: read } = renderHook(() => useIntent("p1"), { wrapper });
    await waitFor(() => expect(read.current.data?.intent).toBe("old"));
    const { result } = renderHook(() => useRecomputeIntent("p1"), { wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });
    // protects the recompute endpoint path
    expect(post).toHaveBeenCalledWith("/pulls/p1/intent/recompute");
    // protects that the response is written to the cache without a refetch
    expect(qc.getQueryData<PrIntentRecord>(intentKeys.detail("p1"))?.intent).toBe("new");
    expect(get).toHaveBeenCalledTimes(1);
  });
});
