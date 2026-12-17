import type { FindingGroup, GroupVerdict, MultiRunRun } from "@devdigest/shared/contracts/multi-agent";

export function visibleGroups(groups: FindingGroup[], onlyConflicts: boolean): FindingGroup[] {
  return onlyConflicts ? groups.filter((g) => g.is_conflict) : groups;
}

export function finishedCount(runs: MultiRunRun[]): number {
  return runs.filter((r) => r.status === "done").length;
}

/** Message key for a cell without a severity; "failed" is said only about a run that failed. */
export function cellTextKey(v: GroupVerdict): "didNotFlag" | "runDeleted" | "notFinished" | "noResult" {
  if (v.verdict === "did_not_flag") return "didNotFlag";
  if (v.run_status === null) return "runDeleted";
  return v.run_status === "queued" || v.run_status === "running" ? "notFinished" : "noResult";
}
