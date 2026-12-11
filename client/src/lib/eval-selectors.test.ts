import { describe, it, expect } from "vitest";
import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline";
import { isSingleArmSkillRun, latestFinishedFullPaired, latestFinishedPaired } from "./eval-selectors";

const run = (id: string, o: Partial<EvalRunSummary> = {}) =>
  ({
    id,
    owner_kind: "skill",
    status: "done",
    scope: "full",
    arms: 2,
    pairing: { paired_cases: 1 },
    ...o,
  }) as unknown as EvalRunSummary;

describe("eval selectors", () => {
  it("subset-only history -> no full paired", () => {
    const h = [run("a", { scope: "subset" }), run("b", { scope: "subset" })];
    expect(latestFinishedFullPaired(h)).toBeNull();
    expect(latestFinishedPaired(h)?.id).toBe("a");
  });

  it("newer subset after full paired -> full selector keeps the full run, paired selector returns the subset", () => {
    const h = [run("new-subset", { scope: "subset" }), run("old-full")]; // newest first
    expect(latestFinishedFullPaired(h)?.id).toBe("old-full");
    expect(latestFinishedPaired(h)?.id).toBe("new-subset");
  });

  it("legacy single-arm skipped by paired selectors", () => {
    const legacy = run("legacy", { arms: undefined, pairing: undefined });
    const h = [legacy, run("running", { status: "running" }), run("failed", { status: "failed" })];
    expect(latestFinishedFullPaired(h)).toBeNull();
    expect(latestFinishedPaired(h)).toBeNull();
    expect(isSingleArmSkillRun(legacy)).toBe(true);
    expect(isSingleArmSkillRun(run("p"))).toBe(false);
    expect(isSingleArmSkillRun(run("agent", { owner_kind: "agent", arms: undefined }))).toBe(false);
  });
});
