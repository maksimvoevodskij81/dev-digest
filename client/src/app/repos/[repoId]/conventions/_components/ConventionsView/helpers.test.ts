import { describe, it, expect } from "vitest";
import { countAccepted } from "./helpers";

describe("ConventionsView helpers", () => {
  it("countAccepted counts only accepted", () => {
    expect(countAccepted(undefined)).toBe(0);
    expect(countAccepted([{ status: "accepted" }, { status: "pending" }, { status: "rejected" }, { status: "accepted" }])).toBe(2);
  });
});
