import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const get = vi.fn();
vi.mock("../api", () => ({ api: { get: (...a: unknown[]) => get(...a) } }));

import { useAgentPerformance } from "./agent-performance";

function setup(args: Parameters<typeof useAgentPerformance>[0]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useAgentPerformance(args), { wrapper });
}

beforeEach(() => get.mockReset());

describe("useAgentPerformance", () => {
  it("sends computed instants and agent_id", async () => {
    get.mockResolvedValue({ agents: [] });
    const { result } = setup({ period: "custom", from: "2026-12-01", to: "2026-12-03", agentId: "ag-1" });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const url = new URL(get.mock.calls[0]![0] as string, "http://x");
    expect(url.pathname).toBe("/agents/performance");
    expect(url.searchParams.get("from")).toBe(new Date(2026, 11, 1).toISOString());
    expect(url.searchParams.get("to")).toBe(new Date(2026, 11, 4).toISOString());
    expect(url.searchParams.get("agent_id")).toBe("ag-1");
  });

  it("sends no request for an invalid range", () => {
    const { result } = setup({ period: "custom", from: "2026-12-05", to: "2026-12-01" });
    expect(result.current.fetchStatus).toBe("idle");
    expect(get).not.toHaveBeenCalled();
  });

  it("starts empty when a period is opened again, never with the old numbers (AC-10)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    get.mockResolvedValue({ agents: [] });
    const { result, rerender } = renderHook((p: { period: "1d" | "30d" }) => useAgentPerformance({ ...p, from: "", to: "" }), {
      wrapper,
      initialProps: { period: "30d" },
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    rerender({ period: "1d" });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await new Promise((r) => setTimeout(r, 5));
    let answer!: (v: unknown) => void;
    get.mockReturnValue(new Promise((r) => (answer = r))); // slow API
    rerender({ period: "30d" });
    const shown = result.current.data;
    answer({ agents: [] });
    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"));
    // while the slow request ran, the first answer for 30 days was gone, so the screen had a skeleton
    expect(shown).toBeUndefined();
  });
});
