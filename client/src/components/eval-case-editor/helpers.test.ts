import { describe, it, expect } from "vitest";
import { parseDiffCoverage, expectationProblem, parseWarning } from "./helpers";

const DIFF = ["diff --git a/src/a.ts b/src/a.ts", "--- a/src/a.ts", "+++ b/src/a.ts", "@@ -10,2 +10,3 @@", " ctx", "+add", " ctx2"].join("\n");

describe("eval-case-editor helpers", () => {
  it("covers new-side lines and reports expectations outside the diff", () => {
    const cov = parseDiffCoverage(DIFF);
    // hunk starts at new line 10 and covers 10..12
    expect([...(cov.get("src/a.ts") ?? [])]).toEqual([10, 11, 12]);
    expect(expectationProblem(cov, { file: "src/a.ts", start_line: 11, end_line: 11 })).toBeNull();
    expect(expectationProblem(cov, { file: "src/a.ts", start_line: 50, end_line: 51 })).toEqual({ kind: "lines" });
    expect(expectationProblem(cov, { file: "x.ts", start_line: 1, end_line: 1 })).toEqual({ kind: "file", file: "x.ts" });
    expect(parseWarning("Diff reduced to src/a.ts (PR diff too large)")).toEqual({ kind: "reduced", file: "src/a.ts" });
  });
});
