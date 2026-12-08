import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BlastRadiusResponse } from "@devdigest/shared/contracts/blast.js";

const get = vi.fn();
vi.mock("../api", () => ({ api: { get: (...a: unknown[]) => get(...a) } }));

import { blastKeys, useBlastRadius } from "./blast";

const blast = (): BlastRadiusResponse => ({
  changed_symbols: [],
  downstream: [],
  stats: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
  degraded: false,
  reason: null,
  repo_id: "r1",
  repo_full_name: "o/r",
  commit_sha: "abc",
  max_callers_per_symbol: 20,
} as unknown as BlastRadiusResponse);

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

describe("useBlastRadius", () => {
  beforeEach(() => get.mockReset());

  it("fetches /pulls/:id/blast", async () => {
    get.mockResolvedValue(blast());
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useBlastRadius("p1"), { wrapper });
    await waitFor(() => expect(result.current.data?.repo_id).toBe("r1"));
    // protects the endpoint path
    expect(get).toHaveBeenCalledWith("/pulls/p1/blast");
    // protects the key used for invalidation after resync
    expect(blastKeys.detail("p1")).toEqual(["blast", "p1"]);
    expect(qc.getQueryData(blastKeys.detail("p1"))).toEqual(blast());
  });

  it("is disabled without prId", () => {
    const { wrapper } = setup();
    renderHook(() => useBlastRadius(null), { wrapper });
    expect(get).not.toHaveBeenCalled();
  });
});
