import type { MultiRun } from "@devdigest/shared/contracts/multi-agent";

export type ViewMode = "columns" | "tabs";
export const MODE_KEY = "devdigest.multiAgent.viewMode";
const TERMINAL = new Set(["done", "failed", "cancelled"]);

/** Safe on the server and when storage throws (private mode, quota). */
export function readMode(): ViewMode {
  try {
    return globalThis.localStorage?.getItem(MODE_KEY) === "tabs" ? "tabs" : "columns";
  } catch {
    return "columns";
  }
}

export function writeMode(mode: ViewMode): void {
  try {
    globalThis.localStorage?.setItem(MODE_KEY, mode);
  } catch {
    /* mode just is not remembered */
  }
}

/** Changes whenever a run enters a terminal status (polling may learn it before SSE). */
export function terminalSignature(runs: MultiRun["runs"]): string {
  return runs.map((r) => (r.status && TERMINAL.has(r.status) ? r.status : "-")).join(",");
}

export function startNewHref(repoId: string, multiRun: MultiRun): string {
  const ids = multiRun.runs.map((r) => r.agent_id).filter((id): id is string => !!id);
  const q = new URLSearchParams({ pr: multiRun.pr_id, agents: ids.join(","), new: "1" });
  return `/repos/${repoId}/multi-agent?${q.toString()}`;
}
