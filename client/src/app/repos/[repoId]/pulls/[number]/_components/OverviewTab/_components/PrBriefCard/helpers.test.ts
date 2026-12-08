import { describe, it, expect } from "vitest";
import { firstFocusLine, missingLabelKeys } from "./helpers";

describe("firstFocusLine", () => {
  const focus = [
    { file: "a.ts", line: 12, reason: "x" },
    { file: "a.ts", line: 30, reason: "y" },
  ];
  it("returns the first matching line, ignoring a leading ./", () => {
    expect(firstFocusLine("./a.ts", focus)).toBe(12);
  });
  it("returns null without a match", () => {
    expect(firstFocusLine("b.ts", focus)).toBeNull();
  });
});

describe("missingLabelKeys", () => {
  it("maps sources and attaches the blast reason", () => {
    expect(missingLabelKeys({ missing: ["intent", "blast", "specs"], blast_reason: "index_failed" })).toEqual([
      { key: "block.intent", reason: null },
      { key: "block.blast", reason: "index_failed" },
      { key: "missing.specs", reason: null },
    ]);
  });
  it("is empty when nothing is missing", () => {
    expect(missingLabelKeys({ missing: [], blast_reason: null })).toEqual([]);
  });
});
