import { describe, it, expect } from "vitest";
import { canSaveRule, confidencePct, evidenceLabel, evidenceUrl, nextStatusPatch } from "./helpers";

const EV = { evidence_path: "src/a b.ts", evidence_line_start: 3, evidence_line_end: 3 };

describe("ConventionCard helpers", () => {
  it("evidenceLabel collapses a single-line range", () => {
    expect(evidenceLabel(EV)).toBe("src/a b.ts:3");
    expect(evidenceLabel({ ...EV, evidence_line_end: 9 })).toBe("src/a b.ts:3–9");
  });

  it("evidenceUrl encodes the path and needs repo + branch", () => {
    expect(evidenceUrl(EV, "o/r", "main")).toBe("https://github.com/o/r/blob/main/src/a%20b.ts#L3");
    expect(evidenceUrl(EV, null, "main")).toBeNull();
    expect(evidenceUrl(EV, "o/r", undefined)).toBeNull();
  });

  it("confidencePct rounds and clamps", () => {
    expect(confidencePct(0.874)).toBe(87);
    expect(confidencePct(1.4)).toBe(100);
    expect(confidencePct(-1)).toBe(0);
  });

  it("nextStatusPatch toggles back to pending", () => {
    expect(nextStatusPatch("pending", "accepted")).toEqual({ status: "accepted" });
    expect(nextStatusPatch("accepted", "accepted")).toEqual({ status: "pending" });
    expect(nextStatusPatch("accepted", "rejected")).toEqual({ status: "rejected" });
  });

  it("canSaveRule needs a changed rule of 3..500 chars", () => {
    expect(canSaveRule("same", "same")).toBe(false);
    expect(canSaveRule("ab", "same")).toBe(false);
    expect(canSaveRule("x".repeat(501), "same")).toBe(false);
    expect(canSaveRule(" new rule ", "same")).toBe(true);
  });
});
