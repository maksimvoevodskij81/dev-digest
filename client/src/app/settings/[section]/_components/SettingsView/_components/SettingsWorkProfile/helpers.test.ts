import { describe, it, expect } from "vitest";
import { parseOwners } from "./helpers";

describe("parseOwners", () => {
  it("trims entries and drops blank lines", () => {
    // Blank and whitespace-only lines vanish; names are trimmed.
    expect(parseOwners(" SkillsTown \n\n   \nacme")).toEqual({ owners: ["SkillsTown", "acme"], error: null });
  });

  it("removes duplicates, ignoring case, keeping the first spelling", () => {
    expect(parseOwners("Acme\nacme\nACME\nother").owners).toEqual(["Acme", "other"]);
  });

  it("accepts 39 chars and rejects 40", () => {
    expect(parseOwners("a".repeat(39)).error).toBeNull();
    const r = parseOwners("a".repeat(40));
    expect(r.error).toBe("tooLong");
    expect(r.offender).toBe("a".repeat(40));
  });

  it("accepts 50 entries and rejects 51", () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `owner${i}`).join("\n");
    expect(parseOwners(lines(50)).error).toBeNull();
    expect(parseOwners(lines(51)).error).toBe("tooMany");
  });

  it("empty text gives an empty list without error", () => {
    expect(parseOwners("")).toEqual({ owners: [], error: null });
  });
});
