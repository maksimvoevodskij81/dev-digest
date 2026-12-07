import { describe, it, expect } from "vitest";
import { scanDate } from "./helpers";

describe("ConventionsHeader helpers", () => {
  it("scanDate parses ISO and rejects junk", () => {
    expect(scanDate("2026-12-01T10:00:00Z")?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
    expect(scanDate("nope")).toBeNull();
    expect(scanDate(null)).toBeNull();
  });
});
