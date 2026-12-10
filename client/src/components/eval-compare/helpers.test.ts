import { describe, it, expect } from "vitest";
import { lineDiff, formatDelta, formatValue, versionOf } from "./helpers";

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

  it("cost below one cent keeps 4 decimals instead of rounding to 0.00", () => {
    // a real eval run costs ~$0.0036; 2 decimals would show "0.00"
    expect(formatValue(0.003608302, "cost")).toBe("$0.0036");
    // one cent and above stays at 2 decimals
    expect(formatValue(0.0125, "cost")).toBe("$0.01");
    // zero is a plain $0.00, not $0.0000
    expect(formatValue(0, "cost")).toBe("$0.00");
    // the delta carries the sign and the same precision
    expect(formatDelta(-0.0026, "cost")).toBe("-$0.0026");
    // unknown cost (an execution errored) stays "-"
    expect(formatValue(null, "cost")).toBe("-");
  });
});
