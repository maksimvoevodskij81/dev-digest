import { describe, it, expect } from "vitest";
import { computeDiff, diffStats, lineDiff } from "./helpers";

const kinds = (old: string, next: string) => lineDiff(old, next).map((l) => `${l.kind[0]}:${l.text}`);

describe("lineDiff (LCS)", () => {
  it("marks identical texts as all same", () => {
    expect(kinds("a\nb", "a\nb")).toEqual(["s:a", "s:b"]);
  });

  it("detects an added and a removed line", () => {
    expect(kinds("a\nb\nc", "a\nc\nd")).toEqual(["s:a", "d:b", "s:c", "a:d"]);
  });

  it("shows a changed line as delete + add", () => {
    expect(kinds("x\nold\ny", "x\nnew\ny")).toEqual(["s:x", "d:old", "a:new", "s:y"]);
  });

  it("handles empty sides", () => {
    expect(kinds("", "a\nb")).toEqual(["a:a", "a:b"]);
    expect(kinds("a", "")).toEqual(["d:a"]);
    expect(lineDiff("", "")).toEqual([]);
  });

  it("keeps old/new line numbers and ignores CRLF vs LF", () => {
    const d = lineDiff("a\r\nb", "a\nz\nb");
    expect(d).toEqual([
      { kind: "same", text: "a", oldNo: 1, newNo: 1 },
      { kind: "add", text: "z", newNo: 2 },
      { kind: "same", text: "b", oldNo: 2, newNo: 3 },
    ]);
  });

  it("counts added and removed lines", () => {
    expect(diffStats(lineDiff("a\nb\nc", "a\nc\nd\ne"))).toEqual({ added: 2, removed: 1 });
  });

  it("trims the common prefix/suffix so a one-line edit in a huge body stays cheap and exact", () => {
    const big = Array.from({ length: 20_000 }, (_, i) => `line ${i}`);
    const edited = [...big];
    edited[10_000] = "changed";
    const r = computeDiff(big.join("\n"), edited.join("\n"), 100);
    expect(r.exact).toBe(true);
    expect(diffStats(r.lines)).toEqual({ added: 1, removed: 1 });
    expect(r.lines.find((l) => l.kind === "add")).toEqual({ kind: "add", text: "changed", newNo: 10_001 });
  });

  it("falls back to a coarse removed/added block when the middle exceeds the cell cap", () => {
    const r = computeDiff("a\nb\nc\nd", "w\nx\ny\nz", 4);
    expect(r.exact).toBe(false);
    expect(diffStats(r.lines)).toEqual({ added: 4, removed: 4 });
  });

  it("keeps line numbers right after the trimmed suffix", () => {
    expect(computeDiff("a\nb\nc", "a\nx\ny\nc").lines.at(-1)).toEqual({
      kind: "same",
      text: "c",
      oldNo: 3,
      newNo: 4,
    });
  });
});
