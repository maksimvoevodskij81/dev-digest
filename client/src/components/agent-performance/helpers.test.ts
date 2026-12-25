import { describe, it, expect } from "vitest";
import type { AgentPerfRow } from "@devdigest/shared";
import { parsePeriod, periodRange, sortRows } from "./helpers";

const NOW = new Date(2026, 11, 25, 15, 30);
const custom = (from: string, to: string) => ({ period: "custom" as const, from, to });

describe("periodRange", () => {
  it("presets are rolling: to is now", () => {
    expect(periodRange({ period: "1d", from: "", to: "" }, NOW)).toEqual({
      from: new Date(NOW.getTime() - 86_400_000).toISOString(),
      to: NOW.toISOString(),
    });
    const r = periodRange({ period: "30d", from: "", to: "" }, NOW)!;
    expect(new Date(r.to).getTime() - new Date(r.from).getTime()).toBe(30 * 86_400_000);
  });

  it("custom days are local and both inclusive", () => {
    // from = local midnight of the first day, to = local midnight AFTER the last day
    expect(periodRange(custom("2026-12-01", "2026-12-03"), NOW)).toEqual({
      from: new Date(2026, 11, 1).toISOString(),
      to: new Date(2026, 11, 4).toISOString(),
    });
    // one day: from == to is valid and covers that whole day
    expect(periodRange(custom("2026-12-31", "2026-12-31"), NOW)?.to).toBe(new Date(2027, 0, 1).toISOString());
  });

  it("is null for a missing, impossible or reversed range", () => {
    expect(periodRange(custom("", "2026-12-03"), NOW)).toBeNull();
    expect(periodRange(custom("2026-12-01", ""), NOW)).toBeNull();
    expect(periodRange(custom("2026-02-31", "2026-03-03"), NOW)).toBeNull();
    expect(periodRange(custom("2026-12-04", "2026-12-03"), NOW)).toBeNull();
  });
});

describe("parsePeriod", () => {
  it("defaults to 30 days and ignores junk", () => {
    expect(parsePeriod(() => null).period).toBe("30d");
    expect(parsePeriod((k) => (k === "period" ? "zzz" : null)).period).toBe("30d");
    expect(parsePeriod((k) => ({ period: "custom", from: "2026-12-01" })[k] ?? null)).toEqual({ period: "custom", from: "2026-12-01", to: "" });
  });
});

const row = (name: string, over: Partial<AgentPerfRow>): AgentPerfRow => ({
  agent_id: name, agent_name: name, provider: null, model: null, runs: 3, findings_total: 0, accepted: 0, dismissed: 0,
  accept_rate: null, dismiss_rate: null, avg_findings_per_run: null, total_cost_usd: null, avg_cost_usd: null,
  avg_latency_ms: null, last_run_at: null, findings_by_severity: { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 },
  trend: [], unsuccessful_runs: 0, priced_runs: 0, decided: 0, ...over,
});

describe("sortRows", () => {
  const rows = [
    row("small-high", { accept_rate: 1, decided: 2 }),
    row("big-low", { accept_rate: 0.4, decided: 10 }),
    row("big-high", { accept_rate: 0.9, decided: 10 }),
    row("no-decisions", { accept_rate: null, decided: 0 }),
    row("no-runs", { runs: 0 }),
  ];
  const names = (dir: "asc" | "desc") => sortRows(rows, "accept_rate", dir).map((r) => r.agent_name);

  it("keeps small samples after the others in both directions", () => {
    expect(names("desc")).toEqual(["big-high", "big-low", "small-high", "no-decisions", "no-runs"]);
    expect(names("asc")).toEqual(["big-low", "big-high", "small-high", "no-decisions", "no-runs"]);
  });

  it("sorts by runs and puts rows without runs last", () => {
    const r = [row("a", { runs: 1 }), row("b", { runs: 0 }), row("c", { runs: 5 })];
    expect(sortRows(r, "runs", "desc").map((x) => x.agent_name)).toEqual(["c", "a", "b"]);
    expect(sortRows(r, "runs", "asc").map((x) => x.agent_name)).toEqual(["a", "c", "b"]);
  });
});
