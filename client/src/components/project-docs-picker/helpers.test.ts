import { describe, it, expect } from "vitest";
import type { AttachmentsView, ProjectDoc } from "@devdigest/shared/contracts/project-context.js";
import { buildSaveBody, filterDocs, isOverBudget, mergeRows, selectionTotals } from "./helpers";

const doc = (path: string, o: Partial<ProjectDoc> = {}): ProjectDoc => ({
  path,
  type: "spec",
  size_bytes: 100,
  tokens: 10,
  tokens_estimated: false,
  updated_at: null,
  used_by_agents: 0,
  ...o,
});

describe("filterDocs", () => {
  it("matches case-insensitive substrings and keeps all on blank", () => {
    const items = [{ path: "specs/A.md" }, { path: "docs/b.md" }];
    expect(filterDocs(items, "SPEC")).toEqual([{ path: "specs/A.md" }]);
    expect(filterDocs(items, "  ")).toHaveLength(2);
  });
});

describe("selectionTotals", () => {
  it("sums checked listed docs and flags estimates", () => {
    const docs = [doc("a.md", { tokens: 5 }), doc("b.md", { tokens: 7, tokens_estimated: true }), doc("c.md")];
    expect(selectionTotals(docs, new Set(["a.md", "b.md", "ghost.md"]))).toEqual({
      count: 2,
      tokens: 12,
      hasEstimate: true,
    });
    expect(selectionTotals(docs, new Set())).toEqual({ count: 0, tokens: 0, hasEstimate: false });
  });
});

describe("isOverBudget", () => {
  it("is true only above 16000", () => {
    expect(isOverBudget(16000)).toBe(false);
    expect(isOverBudget(16001)).toBe(true);
  });
});

describe("mergeRows", () => {
  const view: AttachmentsView = { repo_id: "r", paths: ["a.md", "gone.md"], not_in_repo: ["gone.md"] };
  it("marks attached, too-large and not-in-repo rows", () => {
    const rows = mergeRows([doc("a.md"), doc("big.md", { size_bytes: 600 * 1024 })], view);
    expect(rows.map((r) => [r.path, r.attached, r.notInRepo, r.tooLarge])).toEqual([
      ["a.md", true, false, false],
      ["big.md", false, false, true],
      ["gone.md", true, true, false],
    ]);
  });
  it("handles an undefined view", () => {
    expect(mergeRows([doc("a.md")], undefined)[0]?.attached).toBe(false);
  });
});

describe("buildSaveBody", () => {
  it("sends checked listed paths and only explicit detaches", () => {
    const body = buildSaveBody("r1", [doc("a.md"), doc("b.md")], new Set(["a.md", "stale.md"]), new Set(["old.md"]));
    expect(body).toEqual({ repo_id: "r1", paths: ["a.md"], detach: ["old.md"] });
  });
});
