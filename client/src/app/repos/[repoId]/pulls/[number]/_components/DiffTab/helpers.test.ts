import { describe, it, expect } from "vitest";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiff, SmartDiffRole } from "@devdigest/shared";
import { buildGroupView, groupForPath, selectLatestFindings } from "./helpers";

describe("groupForPath", () => {
  const groups = [
    { role: "core", files: [{ path: "src/a.ts" }] },
    { role: "boilerplate", files: [{ path: "pnpm-lock.yaml" }] },
  ];
  it("finds the group holding the path", () => {
    expect(groupForPath(groups, "pnpm-lock.yaml")?.role).toBe("boilerplate");
  });
  it("returns null when absent", () => {
    expect(groupForPath(groups, "nope.ts")).toBeNull();
  });
});

function finding(id: string): FindingRecord {
  return {
    id,
    severity: "WARNING",
    category: "bug",
    title: id,
    file: "a.ts",
    start_line: 1,
    end_line: 1,
    rationale: "r",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r",
    accepted_at: null,
    dismissed_at: null,
  } as FindingRecord;
}

function review(
  id: string,
  agent: string | null,
  at: string,
  ids: string[],
  kind: "review" | "summary" = "review",
  source?: string,
): ReviewRecord {
  return {
    id,
    pr_id: "p",
    agent_id: agent,
    run_id: null,
    kind,
    verdict: null,
    summary: null,
    score: null,
    model: null,
    created_at: at,
    ...(source ? { source } : {}),
    findings: ids.map(finding),
  } as ReviewRecord;
}

describe("selectLatestFindings", () => {
  it("keeps only the newest review per agent and drops summaries", () => {
    const out = selectLatestFindings([
      review("old-a", "A", "2026-01-01T00:00:00Z", ["a-old"]),
      review("new-a", "A", "2026-01-03T00:00:00Z", ["a-new"]),
      review("b", "B", "2026-01-02T00:00:00Z", ["b1"]),
      // newest overall, but a summary: must not hide agent A's review
      review("sum", "A", "2026-01-09T00:00:00Z", ["sum-f"], "summary"),
    ]);
    // protects: one "Run all agents" shows every agent's latest findings, never stale or summary ones
    expect(out.map((f) => f.id).sort()).toEqual(["a-new", "b1"]);
  });

  it("ignores external reviews and leaves agent buckets unchanged", () => {
    const out = selectLatestFindings([
      review("a", "A", "2026-01-01T00:00:00Z", ["a1"]),
      // newer, external, same agent_id null bucket as a human import: must not appear or hide anything
      review("ext", null, "2026-01-09T00:00:00Z", ["ext1"], "review", "copilot"),
      review("ext2", "A", "2026-01-10T00:00:00Z", ["ext2"], "review", "aikido"),
      review("dd", null, "2026-01-02T00:00:00Z", ["dd1"], "review", "devdigest"),
    ]);
    // protects: imported comments never replace or add to the "latest per agent" findings
    expect(out.map((f) => f.id).sort()).toEqual(["a1", "dd1"]);
  });

  it("returns an empty list when there are no reviews", () => {
    // protects: no crash / phantom findings before the first review
    expect(selectLatestFindings([])).toEqual([]);
  });
});

const pf = (path: string): PrFile => ({ path, additions: 1, deletions: 0, patch: null }) as unknown as PrFile;
const sf = (path: string, finding_lines: number[] = []) => ({ path, additions: 1, deletions: 0, finding_lines });
const smart = (groups: Record<SmartDiffRole, ReturnType<typeof sf>[]>): SmartDiff => ({
  groups: (["core", "tests", "wiring", "docs", "boilerplate"] as const).map((role) => ({
    role,
    files: groups[role],
  })),
  split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
});

describe("buildGroupView", () => {
  const files = [pf("README.md"), pf("a.ts"), pf("b.ts"), pf("a.test.ts")];
  const data = smart({
    core: [sf("a.ts", [1, 2, 3]), sf("b.ts", [4, 5])],
    tests: [sf("a.test.ts")],
    wiring: [],
    docs: [sf("README.md")],
    boilerplate: [],
  });

  it("keeps server order, collapses docs/boilerplate and counts files (not findings) with findings", () => {
    const view = buildGroupView(data, files)!;
    // protects: fixed group order incl. empty groups
    expect(view.map((g) => g.role)).toEqual(["core", "tests", "wiring", "docs", "boilerplate"]);
    // protects: 2 files with 5 findings -> counter 2
    expect(view[0]!.findingFiles).toBe(2);
    expect(view[1]!.findingFiles).toBe(0);
    // protects: only low-value groups start collapsed
    expect(view.map((g) => g.collapsed)).toEqual([false, false, false, true, true]);
    // protects: files are the PrFile objects from pr.files (patches included)
    expect(view[0]!.files).toEqual([files[1], files[2]]);
  });

  it("returns null when a PR file is missing from the smart diff", () => {
    // protects: stale/empty smart diff falls back to the original order instead of hiding files
    expect(buildGroupView(data, [...files, pf("new.ts")])).toBeNull();
  });
});
