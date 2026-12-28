import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { FindingRecord } from "@devdigest/shared";
import { Fold } from "./Fold";
import { foldedIdsOf, sortFindings } from "./helpers";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const ui = () => (
  <Fold id="t" summary="Sum">
    <span>inside</span>
  </Fold>
);

describe("Fold", () => {
  it("is closed by default and opens by click or keyboard-reachable button", () => {
    render(ui());
    // expected: closed, content not rendered
    const b = screen.getByRole("button", { name: "Sum" });
    expect(b).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("inside")).toBeNull();
    fireEvent.click(b);
    // expected: open, content rendered
    expect(b).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("inside")).toBeInTheDocument();
  });

  it("remembers open after a remount", () => {
    const { unmount } = render(ui());
    fireEvent.click(screen.getByRole("button", { name: "Sum" }));
    unmount();
    render(ui());
    // expected: still open
    expect(screen.getByText("inside")).toBeInTheDocument();
  });

  it("works when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    render(ui());
    // expected: closed by default, and a click still opens it without an error
    fireEvent.click(screen.getByRole("button", { name: "Sum" }));
    expect(screen.getByText("inside")).toBeInTheDocument();
  });
});

describe("fold helpers", () => {
  const f = (id: string, severity: string, accepted_at: string | null = null) => ({ id, severity, accepted_at, dismissed_at: null }) as unknown as FindingRecord;

  it("folds what was decided at first sight, not what is decided later", () => {
    const seen = new Set<string>();
    const folded = new Set<string>();
    foldedIdsOf([f("a", "WARNING"), f("b", "WARNING", "t")], seen, folded);
    // expected: only b is folded
    expect([...folded]).toEqual(["b"]);
    foldedIdsOf([f("a", "WARNING", "t"), f("b", "WARNING", "t"), f("c", "WARNING", "t")], seen, folded);
    // expected: a decided during the visit stays out; c arrived decided and is folded
    expect([...folded].sort()).toEqual(["b", "c"]);
  });

  it("sorts not folded first, then by severity, otherwise keeps the order", () => {
    const list = [f("w1", "WARNING"), f("c1", "CRITICAL"), f("d", "CRITICAL"), f("w2", "WARNING")];
    // expected: d (folded) last; critical before warning; w1 before w2 (stable)
    expect(sortFindings(list, new Set(["d"])).map((x) => x.id)).toEqual(["c1", "w1", "w2", "d"]);
  });
});
