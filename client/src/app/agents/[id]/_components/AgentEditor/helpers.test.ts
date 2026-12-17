import { describe, it, expect } from "vitest";
import { resolveEditorTab } from "./helpers";

describe("resolveEditorTab", () => {
  it("returns a known tab as-is", () => {
    expect(resolveEditorTab("config")).toBe("config");
    expect(resolveEditorTab("skills")).toBe("skills");
  });
  it("?tab=evals resolves", () => {
    expect(resolveEditorTab("evals")).toBe("evals");
  });
  it("?tab=ci resolves", () => {
    expect(resolveEditorTab("ci")).toBe("ci");
  });
  it("falls back to config for missing or unknown values", () => {
    expect(resolveEditorTab(null)).toBe("config");
    expect(resolveEditorTab(undefined)).toBe("config");
    expect(resolveEditorTab("")).toBe("config");
    expect(resolveEditorTab("stats")).toBe("config");
    expect(resolveEditorTab("CONFIG")).toBe("config");
  });
});
