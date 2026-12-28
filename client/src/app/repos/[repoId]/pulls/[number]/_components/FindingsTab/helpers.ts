import type { RunSummary } from "@devdigest/shared";

/** One row per agent whose NEWEST run failed; a newer done, running or cancelled run clears it. */
export function failedLatestRuns(runs: RunSummary[] | undefined): RunSummary[] {
  const latest = new Map<string, RunSummary>();
  const at = (r: RunSummary) => Date.parse(r.ran_at ?? "") || 0;
  for (const r of runs ?? []) {
    const key = r.agent_id ?? r.agent_name ?? r.run_id;
    const cur = latest.get(key);
    if (!cur || at(r) > at(cur)) latest.set(key, r);
  }
  return [...latest.values()].filter((r) => r.status === "failed");
}
