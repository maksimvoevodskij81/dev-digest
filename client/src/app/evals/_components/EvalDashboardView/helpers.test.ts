import { describe, it, expect } from "vitest";
import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline";
import { mergeRecentRuns, trendPoints, toSkipCode } from "./helpers";

const r = (id: string, day: number, kind: "agent" | "skill" = "agent") =>
  ({ id, owner_kind: kind, started_at: `2026-05-${String(day).padStart(2, "0")}T00:00:00Z` }) as EvalRunSummary;

describe("dashboard helpers", () => {
  it("merges active agent runs, dedupes, sorts newest first, caps at 20", () => {
    // skill runs never enter the agent list; a duplicate id appears once
    const out = mergeRecentRuns([r("a", 1), r("b", 2)], [r("c", 3), r("b", 2), r("s", 9, "skill")]);
    expect(out.map((x) => x.id)).toEqual(["c", "b", "a"]);
    const many = Array.from({ length: 25 }, (_, i) => r(`x${i}`, i + 1));
    expect(mergeRecentRuns(many, [])).toHaveLength(20);
  });

  it("trendPoints needs two non-null points; toSkipCode knows only 3 codes", () => {
    expect(trendPoints([null, 0.5])).toBeNull();
    expect(trendPoints([0.2, null, 0.5])).toEqual([0.2, 0.5]);
    expect(toSkipCode("run_active")).toBe("run_active");
    expect(toSkipCode("nope")).toBeNull();
    expect(toSkipCode(undefined)).toBeNull();
  });
});
