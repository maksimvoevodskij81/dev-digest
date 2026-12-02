import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { usePublishHeight } from "./usePublishHeight";
import { PR_HEADER_HEIGHT_VAR } from "./constants";

class FakeResizeObserver {
  static last: FakeResizeObserver | null = null;
  disconnect = vi.fn();
  constructor(public cb: () => void) {
    FakeResizeObserver.last = this;
  }
  observe() {}
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty(PR_HEADER_HEIGHT_VAR);
});

function elementWithHeight(h: number) {
  const el = document.createElement("div");
  Object.defineProperty(el, "offsetHeight", { configurable: true, get: () => h });
  return el;
}

describe("usePublishHeight", () => {
  it("publishes the header height, follows resizes and clears it on unmount", () => {
    // Sticky group headers read this variable to stick under the PR header, not over it.
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const el = elementWithHeight(140);
    const ref = { current: el };
    const { unmount } = renderHook(() => usePublishHeight(ref));
    const root = document.documentElement.style;
    expect(root.getPropertyValue(PR_HEADER_HEIGHT_VAR)).toBe("140px");

    Object.defineProperty(el, "offsetHeight", { configurable: true, get: () => 180 });
    FakeResizeObserver.last!.cb();
    expect(root.getPropertyValue(PR_HEADER_HEIGHT_VAR)).toBe("180px");

    unmount();
    expect(FakeResizeObserver.last!.disconnect).toHaveBeenCalled();
    expect(root.getPropertyValue(PR_HEADER_HEIGHT_VAR)).toBe("");
  });

  it("does nothing without ResizeObserver", () => {
    // Old browsers / jsdom: the group header falls back to top: 0.
    vi.stubGlobal("ResizeObserver", undefined);
    renderHook(() => usePublishHeight({ current: elementWithHeight(140) } as React.RefObject<HTMLDivElement>));
    expect(document.documentElement.style.getPropertyValue(PR_HEADER_HEIGHT_VAR)).toBe("");
  });
});
