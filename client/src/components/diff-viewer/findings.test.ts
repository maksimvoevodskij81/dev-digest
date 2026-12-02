import { describe, it, expect } from "vitest";
import type { FindingRecord, Severity } from "@devdigest/shared";
import { findingsForFile, partitionFindings, worstSeverity } from "./findings";
import { keysForLine } from "./comments";
import { parsePatch } from "./helpers";

function mk(id: string, severity: Severity, file: string, line: number): FindingRecord {
  return {
    id,
    severity,
    category: "bug",
    title: id,
    file,
    start_line: line,
    end_line: line,
    rationale: "r",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  } as FindingRecord;
}

const PATCH = ["@@ -1,3 +1,3 @@", " keep", "-removed", "+added", " tail"].join("\n");

function renderedKeys(): Set<string> {
  const keys = new Set<string>();
  for (const ln of parsePatch(PATCH)) for (const k of keysForLine(ln)) keys.add(k);
  return keys;
}

describe("partitionFindings", () => {
  it("matches findings on rendered RIGHT lines and leaves the rest unanchored", () => {
    const onAdded = mk("a", "WARNING", "f.ts", 2);
    const outside = mk("b", "CRITICAL", "f.ts", 99);
    const { matched, unanchored } = partitionFindings([onAdded, outside], renderedKeys());
    // protects: a finding inside a hunk anchors to its line key
    expect(matched.get("RIGHT:2")).toEqual([onAdded]);
    // protects: a finding outside every hunk is surfaced, not dropped
    expect(unanchored).toEqual([outside]);
  });

  it("groups several findings on one line under the same key", () => {
    const a = mk("a", "WARNING", "f.ts", 1);
    const b = mk("b", "SUGGESTION", "f.ts", 1);
    const { matched } = partitionFindings([a, b], renderedKeys());
    // protects: multiple findings per line are all kept
    expect(matched.get("RIGHT:1")).toEqual([a, b]);
  });

  it("treats a deleted-only line (LEFT key only) as unanchored", () => {
    const f = mk("d", "WARNING", "f.ts", 2);
    const { matched, unanchored } = partitionFindings([f], new Set(["LEFT:2"]));
    // protects: findings anchor to RIGHT only, so LEFT-only lines fall to the outside block
    expect(matched.size).toBe(0);
    expect(unanchored).toEqual([f]);
  });
});

describe("worstSeverity", () => {
  it("ranks CRITICAL > WARNING > SUGGESTION", () => {
    // protects: the worst severity drives the dot/bar colour
    expect(worstSeverity([mk("a", "SUGGESTION", "f", 1), mk("b", "WARNING", "f", 1)])).toBe("WARNING");
    expect(
      worstSeverity([mk("a", "WARNING", "f", 1), mk("b", "CRITICAL", "f", 1), mk("c", "SUGGESTION", "f", 1)]),
    ).toBe("CRITICAL");
  });
  it("returns null for no findings", () => {
    // protects: no findings means no dot/bar
    expect(worstSeverity([])).toBeNull();
  });
});

describe("findingsForFile", () => {
  it("keeps only findings for the given path", () => {
    const a = mk("a", "WARNING", "a.ts", 1);
    const b = mk("b", "WARNING", "b.ts", 1);
    // protects: a file card never shows another file's findings
    expect(findingsForFile([a, b], "b.ts")).toEqual([b]);
    expect(findingsForFile([a, b], "c.ts")).toEqual([]);
  });
});
