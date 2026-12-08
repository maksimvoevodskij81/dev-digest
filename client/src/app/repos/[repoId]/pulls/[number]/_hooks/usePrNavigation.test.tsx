import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

const push = vi.fn();
const replace = vi.fn();
let query = "tab=overview&file=old.ts&line=3";
vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "r1", number: "7" }),
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(query),
}));

import { parseDiffFocus, usePrNavigation } from "./usePrNavigation";

beforeEach(() => {
  push.mockClear();
  replace.mockClear();
  query = "tab=overview&file=old.ts&line=3";
});

describe("usePrNavigation", () => {
  it("openInDiff pushes (not replaces) with encoded file and line", () => {
    const { result } = renderHook(() => usePrNavigation());
    result.current.openInDiff("src/a b.ts", 12);
    expect(replace).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
    const url = new URL(push.mock.calls[0]![0] as string, "http://x");
    expect(url.pathname).toBe("/repos/r1/pulls/7");
    expect(url.searchParams.get("tab")).toBe("diff");
    expect(url.searchParams.get("file")).toBe("src/a b.ts");
    expect(url.searchParams.get("line")).toBe("12");
  });

  it("null line leaves line out", () => {
    const { result } = renderHook(() => usePrNavigation());
    result.current.openInDiff("a.ts", null);
    expect(push.mock.calls[0]![0]).not.toContain("line=");
  });

  it("setTab replaces and drops file/line", () => {
    const { result } = renderHook(() => usePrNavigation());
    result.current.setTab("findings");
    expect(push).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith("/repos/r1/pulls/7?tab=findings");
  });

  it("exposes focus from the URL", () => {
    query = "tab=diff&file=a.ts&line=5";
    const { result } = renderHook(() => usePrNavigation());
    expect(result.current.focus).toEqual({ file: "a.ts", line: 5 });
  });
});

describe("parseDiffFocus", () => {
  const p = (q: string) => parseDiffFocus(new URLSearchParams(q));
  it("rejects line 0 and abc (line becomes null), and a missing file", () => {
    expect(p("file=a.ts&line=0")).toEqual({ file: "a.ts", line: null });
    expect(p("file=a.ts&line=abc")).toEqual({ file: "a.ts", line: null });
    expect(p("line=4")).toBeNull();
    expect(p("file=a.ts&line=9")).toEqual({ file: "a.ts", line: 9 });
  });
});
