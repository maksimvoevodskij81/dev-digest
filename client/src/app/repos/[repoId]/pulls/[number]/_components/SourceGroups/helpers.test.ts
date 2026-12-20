import { describe, expect, it } from "vitest";
import type { ReviewRecord } from "@devdigest/shared";
import { applyFilter, countDecisions, emptyReason, groupExternalBySource, splitReviews } from "./helpers";

type F = ReviewRecord["findings"][number];
const f = (id: string, d: "open" | "accepted" | "dismissed" = "open"): F =>
  ({
    id,
    accepted_at: d === "accepted" ? "t" : null,
    dismissed_at: d === "dismissed" ? "t" : null,
  }) as unknown as F;
const r = (id: string, source: string | undefined, findings: F[]): ReviewRecord =>
  ({ id, source, findings }) as unknown as ReviewRecord;

const reviews = [
  r("a", undefined, [f("1"), f("2", "accepted")]),
  r("c", "copilot", [f("3"), f("4", "dismissed"), f("5")]),
  r("k", "aikido", [f("6", "accepted")]),
];

describe("splitReviews / groupExternalBySource", () => {
  it("separates agent and external reviews", () => {
    const s = splitReviews(reviews);
    // the review without source is an agent review
    expect(s.agent.map((x) => x.id)).toEqual(["a"]);
    expect(s.external.map((x) => x.id)).toEqual(["c", "k"]);
    // groups per source, devdigest never included
    expect(groupExternalBySource(reviews).map((g) => g.source)).toEqual(["copilot", "aikido"]);
  });
});

describe("countDecisions", () => {
  it("counts one source without leaking another (AC-62)", () => {
    const g = groupExternalBySource(reviews);
    // copilot has 2 open + 1 dismissed, aikido's accepted finding is not counted here
    expect(countDecisions(g[0]!.reviews.flatMap((x) => x.findings))).toEqual({ open: 2, accepted: 0, dismissed: 1 });
    expect(countDecisions(g[1]!.reviews.flatMap((x) => x.findings))).toEqual({ open: 0, accepted: 1, dismissed: 0 });
  });
});

describe("applyFilter", () => {
  it("filters by source and decision, cards and counts together", () => {
    const out = applyFilter(reviews, { sources: ["copilot"], decisions: ["open"] });
    // only the copilot review stays, with its open findings
    expect(out.map((x) => x.id)).toEqual(["c"]);
    expect(out[0]!.findings.map((x) => x.id)).toEqual(["3", "5"]);
    expect(countDecisions(out.flatMap((x) => x.findings))).toEqual({ open: 2, accepted: 0, dismissed: 0 });
  });
  it("empty filter keeps everything", () => {
    // no source or decision chosen
    expect(applyFilter(reviews, {})).toEqual(reviews);
  });
});

describe("emptyReason", () => {
  const st = (over: object) => ({
    last_attempt_at: "2026-01-02",
    last_success_at: "2026-01-01",
    last_error: null,
    last_result: null,
    ...over,
  });
  it("tells the three cases apart", () => {
    // agent group with no run
    expect(emptyReason("devdigest", { hasRun: false })).toBe("no_run");
    // import ran fine, nothing came
    expect(emptyReason("copilot", { hasRun: false, importStatus: st({}) })).toBe("nothing_imported");
    // import error from the mutation, or a newer failed attempt in the status
    expect(emptyReason("copilot", { hasRun: false, importError: "boom" })).toBe("import_failed");
    expect(emptyReason("copilot", { hasRun: false, importStatus: st({ last_error: "x" }) })).toBe("import_failed");
    // an old error followed by a success is not a failure
    expect(
      emptyReason("copilot", { hasRun: false, importStatus: st({ last_error: "x", last_attempt_at: "2026-01-01" }) }),
    ).toBe("nothing_imported");
  });
});
