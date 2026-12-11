import { describe, it, expect } from "vitest";
import type { ResolvedProjectDoc } from "@devdigest/shared/contracts/project-context";
import { totals, chipsFor } from "./helpers";

const doc = (over: Partial<ResolvedProjectDoc>): ResolvedProjectDoc => ({
  path: "docs/a.md",
  type: "doc",
  origin: { kind: "agent", id: "a1", name: "Security" },
  status: "attached",
  reason: null,
  tokens: 10,
  text: "x",
  ...over,
});

describe("totals", () => {
  it("sums tokens of attached docs only", () => {
    const r = totals([
      doc({ tokens: 10 }),
      doc({ path: "b.md", tokens: 32 }),
      doc({ path: "c.md", status: "skipped", reason: "over_budget", tokens: 0, text: null }),
    ]);
    expect(r).toEqual({ attached: 2, skipped: 1, tokens: 42 });
  });
  it("is zero for no docs", () => {
    expect(totals([])).toEqual({ attached: 0, skipped: 0, tokens: 0 });
  });
});

describe("chipsFor", () => {
  it("uses attached docs of project_context", () => {
    const chips = chipsFor({
      project_context: [doc({}), doc({ path: "s.md", status: "skipped", reason: "not_found", tokens: 0, text: null })],
      specs_read: ["ignored.md"],
    });
    expect(chips).toEqual([{ path: "docs/a.md", tokens: 10, text: "x" }]);
  });
  it("falls back to specs_read on older traces", () => {
    expect(chipsFor({ specs_read: ["old.md"] })).toEqual([{ path: "old.md", tokens: null, text: null }]);
  });
  it("is empty when project_context is empty", () => {
    expect(chipsFor({ project_context: [], specs_read: ["old.md"] })).toEqual([]);
  });
});
