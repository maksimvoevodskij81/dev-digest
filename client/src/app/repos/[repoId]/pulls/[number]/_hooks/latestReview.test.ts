import { describe, it, expect } from "vitest";
import type { ReviewRecord } from "@devdigest/shared";
import { selectLatestReview } from "./latestReview";

const finding = (severity: string, dismissed_at: string | null = null) => ({ severity, dismissed_at }) as never;
const review = (over: Partial<ReviewRecord>): ReviewRecord =>
  ({
    id: "r", pr_id: "p", kind: "review", verdict: "approve", summary: "s", score: 80,
    agent_name: "Bot", findings: [], ...over,
  }) as ReviewRecord;

describe("selectLatestReview", () => {
  it("skips summary-kind reviews and counts undismissed CRITICAL blockers", () => {
    const res = selectLatestReview([
      review({ kind: "summary", verdict: "comment", summary: "x" }),
      review({
        verdict: "request_changes",
        findings: [finding("CRITICAL"), finding("CRITICAL", "2026-01-01"), finding("LOW")],
      }),
    ]);
    expect(res).toEqual({
      verdict: "request_changes", score: 80, summary: "s", findingsCount: 3, blockers: 1, agentName: "Bot",
    });
  });

  it("returns null with no review", () => {
    expect(selectLatestReview([review({ kind: "summary" })])).toBeNull();
    expect(selectLatestReview(undefined)).toBeNull();
  });
});

describe("selectLatestReview with external reviews", () => {
  it("ignores an external review: it has no verdict", () => {
    const external = review({ verdict: null, source: "copilot", agent_name: null } as Partial<ReviewRecord>);
    expect(selectLatestReview([external])).toBeNull();
  });

  it("keeps the agent verdict when a newer external review comes first", () => {
    const external = review({ verdict: null, source: "copilot", agent_name: null } as Partial<ReviewRecord>);
    // expected: the newest-first list starts with the external review, but the brief shows the agent run
    expect(selectLatestReview([external, review({ verdict: "approve" })])?.verdict).toBe("approve");
  });
});
