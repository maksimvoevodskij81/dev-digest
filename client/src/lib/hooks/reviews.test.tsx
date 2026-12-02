import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../api", () => ({ api: { get: vi.fn(), post: vi.fn() }, API_BASE: "" }));
vi.mock("../toast", () => ({ notify: { error: vi.fn(), success: vi.fn() } }));

import { useRefreshReviewsOnRunsFinished } from "./reviews";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries").mockResolvedValue();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { invalidate, wrapper };
}

describe("useRefreshReviewsOnRunsFinished", () => {
  it("invalidates the reviews prefix when active runs drop from >0 to 0", () => {
    // A finished run adds a review, so reviews + smart-diff counters must refetch.
    const { invalidate, wrapper } = setup();
    const { rerender } = renderHook(
      ({ n }: { n: number | undefined }) => useRefreshReviewsOnRunsFinished("p1", n),
      { wrapper, initialProps: { n: 2 } },
    );
    expect(invalidate).not.toHaveBeenCalled();
    rerender({ n: 0 });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["reviews", "p1"] });
  });

  it("does not invalidate on first load with no runs or while data is loading", () => {
    // Nothing finished: 0 from the start, or undefined while the query loads.
    const { invalidate, wrapper } = setup();
    const { rerender } = renderHook(
      ({ n }: { n: number | undefined }) => useRefreshReviewsOnRunsFinished("p1", n),
      { wrapper, initialProps: { n: undefined as number | undefined } },
    );
    rerender({ n: 0 });
    rerender({ n: 0 });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("does not invalidate while runs are still active", () => {
    // 2 -> 1 runs: one finished but others still run; refresh only at zero.
    const { invalidate, wrapper } = setup();
    const { rerender } = renderHook(
      ({ n }: { n: number | undefined }) => useRefreshReviewsOnRunsFinished("p1", n),
      { wrapper, initialProps: { n: 2 } },
    );
    rerender({ n: 1 });
    expect(invalidate).not.toHaveBeenCalled();
  });
});
