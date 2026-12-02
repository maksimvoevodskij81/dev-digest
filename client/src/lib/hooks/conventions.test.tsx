import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Convention, ConventionList } from "@devdigest/shared/contracts/conventions";

const patch = vi.fn();
const get = vi.fn();
vi.mock("../api", () => ({
  api: { patch: (...a: unknown[]) => patch(...a), get: (...a: unknown[]) => get(...a) },
}));

import { conventionKeys, usePatchConvention } from "./conventions";

const REPO = "r1";
const conv = (id: string): Convention => ({
  id,
  rule: `Rule ${id}`,
  category: "naming",
  evidence_path: "a.ts",
  evidence_snippet: "x",
  evidence_line_start: 1,
  evidence_line_end: 1,
  confidence: 0.5,
  accepted: false,
  status: "pending",
  updated_at: "",
});
const LIST: ConventionList = { scan: null, items: [conv("a"), conv("b")] };

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(conventionKeys.list(REPO), LIST);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => usePatchConvention(REPO), { wrapper });
  const item = (id: string) =>
    qc.getQueryData<ConventionList>(conventionKeys.list(REPO))?.items.find((c) => c.id === id);
  return { result, item };
}

describe("usePatchConvention", () => {
  beforeEach(() => {
    patch.mockReset();
    get.mockReset();
    get.mockResolvedValue(LIST);
  });

  it("applies the status optimistically and PATCHes /conventions/:id", async () => {
    let resolve!: (c: Convention) => void;
    patch.mockReturnValue(new Promise<Convention>((r) => (resolve = r)));
    const { result, item } = setup();
    act(() => result.current.mutate({ id: "a", patch: { status: "accepted" } }));
    await waitFor(() => expect(item("a")?.status).toBe("accepted"));
    expect(item("a")?.accepted).toBe(true);
    expect(patch).toHaveBeenCalledWith("/conventions/a", { status: "accepted" });
    await act(async () => resolve({ ...conv("a"), status: "accepted", accepted: true }));
  });

  it("rolls back on error", async () => {
    let reject!: (e: unknown) => void;
    patch.mockReturnValue(new Promise((_r, rej) => (reject = rej)));
    get.mockReturnValue(new Promise(() => {})); // keep the refetch from overwriting the rollback
    const { result, item } = setup();
    act(() => result.current.mutate({ id: "b", patch: { rule: "New rule text" } }));
    await waitFor(() => expect(item("b")?.rule).toBe("New rule text"));
    await act(async () => reject(new Error("boom")));
    await waitFor(() => expect(item("b")?.rule).toBe("Rule b"));
  });
});
