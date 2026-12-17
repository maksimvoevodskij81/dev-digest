import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const post = vi.fn();
const get = vi.fn();
vi.mock("../api", () => ({ api: { post: (...a: unknown[]) => post(...a), get: (...a: unknown[]) => get(...a) } }));

import { useCiExport, useCiInstallations, useCiPreview, useCiRuns, useRefreshCiRuns } from "./ci";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { wrapper, spy };
}

describe("ci hooks", () => {
  beforeEach(() => {
    post.mockReset();
    get.mockReset();
  });

  it("preview posts the body to the agent path", async () => {
    post.mockResolvedValue({});
    const { wrapper } = setup();
    const { result } = renderHook(() => useCiPreview("a1"), { wrapper });
    await act(() => result.current.mutateAsync({ target: "github_actions", action: "files" } as never));
    // expect: path and body are passed unchanged
    expect(post).toHaveBeenCalledWith("/agents/a1/ci/preview", { target: "github_actions", action: "files" });
  });

  it("export invalidates installations and runs", async () => {
    post.mockResolvedValue({});
    const { wrapper, spy } = setup();
    const { result } = renderHook(() => useCiExport("a1"), { wrapper });
    await act(() => result.current.mutateAsync({} as never));
    // expect: both key prefixes are refreshed
    expect(spy).toHaveBeenCalledWith({ queryKey: ["ci-installations", "a1"] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["ci-runs"] });
  });

  it("refresh posts without body and invalidates runs", async () => {
    post.mockResolvedValue({ ingested: 0, duplicates: 0, rejected: [] });
    const { wrapper, spy } = setup();
    const { result } = renderHook(() => useRefreshCiRuns(), { wrapper });
    await act(() => result.current.mutateAsync());
    // expect: no body, runs prefix invalidated
    expect(post).toHaveBeenCalledWith("/ci/runs/refresh");
    expect(spy).toHaveBeenCalledWith({ queryKey: ["ci-runs"] });
  });

  it("installations reads the agent path", async () => {
    get.mockResolvedValue([]);
    const { wrapper } = setup();
    const { result } = renderHook(() => useCiInstallations("a1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // expect: GET on the agent installations path
    expect(get).toHaveBeenCalledWith("/agents/a1/ci/installations");
  });

  it("runs sends filters, then Load more adds the next page", async () => {
    get
      .mockResolvedValueOnce({ items: [{ id: "r1" }], next_offset: 50 })
      .mockResolvedValueOnce({ items: [{ id: "r2" }], next_offset: null });
    const { wrapper } = setup();
    const { result } = renderHook(() => useCiRuns({ agent_id: "a1", repo: "" }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // expect: empty filter is dropped, offset starts at 0
    expect(get).toHaveBeenNthCalledWith(1, "/ci/runs?offset=0&agent_id=a1");
    expect(result.current.hasNextPage).toBe(true);
    await act(() => result.current.fetchNextPage());
    // expect: second page uses next_offset and items are joined
    expect(get).toHaveBeenNthCalledWith(2, "/ci/runs?offset=50&agent_id=a1");
    await waitFor(() => expect(result.current.data?.items.map((r) => r.id)).toEqual(["r1", "r2"]));
    expect(result.current.hasNextPage).toBe(false);
  });
});
