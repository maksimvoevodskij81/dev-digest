import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBriefResponse } from "@devdigest/shared/contracts/brief-api.js";

const get = vi.fn();
const post = vi.fn();
vi.mock("../api", () => ({
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));

import { briefKeys, useBrief, useGenerateBrief } from "./brief";

const res = (summary: string | null, sha = "abc"): PrBriefResponse =>
  ({
    pr_id: "p1",
    brief: summary ? { summary, risks: [], review_focus: [] } : null,
    meta: null,
    current_head_sha: sha,
    stale: false,
  }) as unknown as PrBriefResponse;

const summaryOf = (d: PrBriefResponse | undefined) =>
  (d?.brief as { summary?: string } | null | undefined)?.summary ?? null;

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

describe("brief hooks", () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
  });

  it("mount -> one GET on the brief path, no POST", async () => {
    get.mockResolvedValue(res(null));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useBrief("p1"), { wrapper });
    await waitFor(() => expect(result.current.data?.pr_id).toBe("p1"));
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("/pulls/p1/brief");
    expect(post).not.toHaveBeenCalled();
    expect(briefKeys.detail("p1")).toEqual(["brief", "p1"]);
    expect(qc.getQueryData(briefKeys.detail("p1"))).toEqual(res(null));
  });

  it("is disabled without prId", () => {
    const { wrapper } = setup();
    renderHook(() => useBrief(null), { wrapper });
    expect(get).not.toHaveBeenCalled();
  });

  it("mutate -> one POST, data seeded at once, then one revalidating GET", async () => {
    get.mockResolvedValueOnce(res(null));
    post.mockResolvedValue(res("fresh"));
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ q: useBrief("p1"), m: useGenerateBrief("p1") }), { wrapper });
    await waitFor(() => expect(result.current.q.data?.pr_id).toBe("p1"));

    let release!: (v: PrBriefResponse) => void;
    get.mockImplementationOnce(() => new Promise<PrBriefResponse>((r) => (release = r)));
    await act(async () => {
      result.current.m.mutate();
    });
    await waitFor(() => expect(summaryOf(result.current.q.data)).toBe("fresh"));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/pulls/p1/brief");
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));

    await act(async () => release(res("fresh", "def")));
    await waitFor(() => expect(result.current.q.data?.current_head_sha).toBe("def"));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("a slow GET started before the POST does not overwrite the seeded data", async () => {
    let releaseOld!: (v: PrBriefResponse) => void;
    get.mockImplementationOnce(() => new Promise<PrBriefResponse>((r) => (releaseOld = r)));
    post.mockResolvedValue(res("fresh"));
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ q: useBrief("p1"), m: useGenerateBrief("p1") }), { wrapper });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));

    get.mockResolvedValue(res("fresh"));
    await act(async () => {
      result.current.m.mutate();
    });
    await waitFor(() => expect(summaryOf(result.current.q.data)).toBe("fresh"));

    await act(async () => releaseOld(res("OLD-STALE")));
    expect(summaryOf(result.current.q.data)).toBe("fresh");
  });
});
