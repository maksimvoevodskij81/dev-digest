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

import { useEvalDraft } from "./eval";
import { externalKeys, useImportComments, useImportOnOpen } from "./external-findings";

const result = { imported: 1, updated: 0, unchanged: 0, flagged_deleted: 0, skipped_by_author: [], truncated: false };

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

beforeEach(() => {
  post.mockReset();
  get.mockReset();
});

describe("useImportOnOpen", () => {
  it("posts once for one prId (re-render does not repeat) and again for a new prId", async () => {
    post.mockResolvedValue(result);
    const { wrapper } = setup();
    const { result: r, rerender } = renderHook(({ id }) => useImportOnOpen(id), {
      wrapper,
      initialProps: { id: "pr-1" },
    });
    await waitFor(() => expect(r.current.isSuccess).toBe(true));
    rerender({ id: "pr-1" });
    // expected: still one POST for pr-1
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/pulls/pr-1/comments/import");
    rerender({ id: "pr-2" });
    // expected: a new prId triggers one more POST
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenLastCalledWith("/pulls/pr-2/comments/import");
  });

  it("failure keeps the previous reviews data, stores the error and does not retry", async () => {
    post.mockRejectedValue(new Error("boom"));
    const { qc, wrapper } = setup();
    qc.setQueryData(["reviews", "pr-1"], [{ id: "rev-1" }]);
    const { result: r } = renderHook(() => useImportOnOpen("pr-1"), { wrapper });
    await waitFor(() => expect(r.current.isError).toBe(true));
    // expected: old reviews stay, one POST only
    expect(qc.getQueryData(["reviews", "pr-1"])).toEqual([{ id: "rev-1" }]);
    expect(post).toHaveBeenCalledTimes(1);
  });
});

describe("useImportComments", () => {
  it("invalidates reviews, import status and links on success", async () => {
    post.mockResolvedValue(result);
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result: r } = renderHook(() => useImportComments("pr-1"), { wrapper });
    await act(async () => {
      await r.current.mutateAsync();
    });
    const keys = spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown[] }).queryKey));
    // expected: reviews prefix, status and links keys
    expect(keys).toContain(JSON.stringify(["reviews", "pr-1"]));
    expect(keys).toContain(JSON.stringify(externalKeys.importStatus("pr-1")));
    expect(keys).toContain(JSON.stringify(externalKeys.links("pr-1")));
  });
});

describe("useEvalDraft owner", () => {
  it("without owner requests the old URL", async () => {
    get.mockResolvedValue({});
    const { wrapper } = setup();
    renderHook(() => useEvalDraft("f1", true), { wrapper });
    await waitFor(() => expect(get).toHaveBeenCalled());
    // expected: no query string
    expect(get).toHaveBeenCalledWith("/findings/f1/eval-draft");
  });

  it("with owner appends owner_kind and owner_id", async () => {
    get.mockResolvedValue({});
    const { wrapper } = setup();
    renderHook(() => useEvalDraft("f1", true, { kind: "skill", id: "s 1" }), { wrapper });
    await waitFor(() => expect(get).toHaveBeenCalled());
    // expected: owner in the query, encoded
    expect(get).toHaveBeenCalledWith("/findings/f1/eval-draft?owner_kind=skill&owner_id=s%201");
  });
});
