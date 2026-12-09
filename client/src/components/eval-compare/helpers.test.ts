import { describe, it, expect } from "vitest";
import { lineDiff, formatDelta, versionOf } from "./helpers";

describe("lineDiff", () => {
  it("lineDiff +/-: marks removed and added lines", () => {
    // a changed line is one del plus one add; untouched lines stay same
    expect(lineDiff("a\nb\nc", "a\nB\nc")).toEqual([
      { type: "same", text: "a" },
      { type: "del", text: "b" },
      { type: "add", text: "B" },
      { type: "same", text: "c" },
    ]);
  });
  it("is bounded at 2000 lines per side", () => {
    const ok = Array.from({ length: 2000 }, (_, i) => `l${i}`).join("\n");
    // exactly 2000 -> diffed; 2001 -> null (too large)
    expect(lineDiff(ok, ok)).not.toBeNull();
    expect(lineDiff(ok, ok + "\nx")).toBeNull();
    expect(lineDiff(ok + "\nx", ok)).toBeNull();
  });
});

describe("format", () => {
  it("delta has sign and null -> -", () => {
    expect(formatDelta(0.04, "ratio")).toBe("+4%");
    expect(formatDelta(-0.02, "ratio")).toBe("-2%");
    expect(formatDelta(null, "cost")).toBe("-");
    expect(versionOf("skill v3")).toBe("3");
  });
});
