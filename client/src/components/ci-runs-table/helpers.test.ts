import { describe, it, expect } from "vitest";
import { formatCost, formatDuration, safeHttpsUrl, shortSha } from "./helpers";

describe("ci-runs-table helpers", () => {
  it("unknown cost is the label, never $0.00; a real 0 is a cost", () => {
    expect(formatCost(null, "unknown")).toBe("unknown");
    expect(formatCost(undefined, "unknown")).toBe("unknown");
    expect(formatCost(0, "unknown")).toBe("$0");
    expect(formatCost(0.0144, "unknown")).toBe("$0.014");
  });
  it("shortSha keeps 7 chars", () => {
    expect(shortSha("0123456789abcdef")).toBe("0123456");
  });
  it("formatDuration", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(125)).toBe("2m 05s");
  });
  it("safeHttpsUrl allows only https", () => {
    expect(safeHttpsUrl("https://github.com/a/b")).toBe("https://github.com/a/b");
    expect(safeHttpsUrl("http://github.com")).toBeNull();
    expect(safeHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpsUrl("nope")).toBeNull();
    expect(safeHttpsUrl(null)).toBeNull();
  });
});
