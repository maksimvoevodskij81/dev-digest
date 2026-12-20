import { describe, it, expect } from "vitest";
import type { MasonBoardItem } from "@devdigest/shared/contracts/mason";
import { ApiError } from "@/lib/api";
import { filterBoard, formatUsd, masonErrorKind, needsOwner, sortBoard, splitBoard, totalTokens } from "./mason";

const tok = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };
function item(key: string, openItems = 0, park: string | null = null): MasonBoardItem {
  return { key, kind: "feature", stage: "plan", park, openItems, tokens: tok, costUsd: 0.5 };
}

describe("mason helpers", () => {
  it("needsOwner is true for open items or a park reason", () => {
    // open items or parked -> needs the owner; neither -> does not
    expect(needsOwner(item("A-1", 1))).toBe(true);
    expect(needsOwner(item("A-1", 0, "waiting"))).toBe(true);
    expect(needsOwner(item("A-1"))).toBe(false);
  });

  it("sortBoard puts needs-owner first, then by key, without mutating", () => {
    const input = [item("B-2"), item("D-4", 2), item("A-1"), item("C-3", 0, "x")];
    const keys = sortBoard(input).map((t) => t.key);
    // needs-owner C-3 and D-4 first (by key), then A-1 and B-2
    expect(keys).toEqual(["C-3", "D-4", "A-1", "B-2"]);
    // the input order is untouched
    expect(input.map((t) => t.key)).toEqual(["B-2", "D-4", "A-1", "C-3"]);
  });

  it("filterBoard keeps all or only needs-owner tickets", () => {
    const input = [item("A-1"), item("B-2", 1)];
    // "all" returns everything, "needs" only B-2
    expect(filterBoard(input, "all")).toHaveLength(2);
    expect(filterBoard(input, "needs").map((t) => t.key)).toEqual(["B-2"]);
  });

  it("formats money and tokens, with a dash for unknown", () => {
    // two decimals, dash for null
    expect(formatUsd(0.5)).toBe("$0.50");
    expect(formatUsd(null)).toBe("-");
    // sum of the four counters, null stays null
    expect(totalTokens(tok)).toBe(10);
    expect(totalTokens(null)).toBeNull();
  });

  it("maps ApiError codes to an error kind", () => {
    const codes = [
      "MASON_NOT_INSTALLED",
      "MASON_HOME_MISSING",
      "MASON_TIMEOUT",
      "MASON_BAD_OUTPUT",
      "MASON_UNSUPPORTED_SCHEMA",
      "MASON_BUSY",
      "MASON_CLI_ERROR",
      "not_found",
      "network_error",
    ];
    // every known code maps to itself
    for (const c of codes) expect(masonErrorKind(new ApiError("x", 500, c))).toBe(c);
    // unknown code, no code and a plain Error map to unknown
    expect(masonErrorKind(new ApiError("x", 500, "SOMETHING"))).toBe("unknown");
    expect(masonErrorKind(new ApiError("x", 500))).toBe("unknown");
    expect(masonErrorKind(new Error("x"))).toBe("unknown");
  });

  it("splitBoard puts done tickets on Archive and old-flow folders apart from other skipped ones", () => {
    const tickets = [item("A-1"), { ...item("D-1"), stage: "done" }, item("A-2")];
    const skipped = [
      { key: "OLD-1", reason: "old-flow" },
      { key: "BAD-1", reason: "no state.json" },
    ];
    const out = splitBoard({ tickets, skipped });
    // done only in archive, the rest in active, order kept
    expect(out.active.map((t) => t.key)).toEqual(["A-1", "A-2"]);
    expect(out.archive.map((t) => t.key)).toEqual(["D-1"]);
    // old-flow goes to archive side, every other reason stays a warning
    expect(out.oldFlow.map((k) => k.key)).toEqual(["OLD-1"]);
    expect(out.skipped.map((k) => k.key)).toEqual(["BAD-1"]);
    expect(splitBoard({ tickets: [], skipped: [] })).toEqual({ active: [], archive: [], skipped: [], oldFlow: [] });
  });
});
