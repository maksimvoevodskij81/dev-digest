import { describe, it, expect } from "vitest";
import { resolveTab } from "./helpers";

describe("resolveTab", () => {
  it("returns a known tab as-is", () => {
    expect(resolveTab("config")).toBe("config");
    expect(resolveTab("versioning")).toBe("versioning");
    expect(resolveTab("evals")).toBe("evals");
  });
  it("falls back to config for missing or unknown values", () => {
    expect(resolveTab(null)).toBe("config");
    expect(resolveTab(undefined)).toBe("config");
    expect(resolveTab("")).toBe("config");
    expect(resolveTab("stats")).toBe("config");
    expect(resolveTab("CONFIG")).toBe("config");
  });
});
