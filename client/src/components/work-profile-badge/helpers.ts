export interface WorkProfileRun {
  profile?: "work" | "personal" | null;
  /** Effective provider/model the run used. */
  provider?: string | null;
  model?: string | null;
  /** Original provider/model when a remap happened. */
  remappedFrom?: { provider: string; model: string } | null;
}

/** "provider/model" pair for a remap (work or personal), or null when the run was not remapped. */
export function remapText(run: WorkProfileRun): { configured: string; ran: string } | null {
  if (!run.profile || !run.remappedFrom) return null;
  return {
    configured: `${run.remappedFrom.provider}/${run.remappedFrom.model}`,
    ran: `${run.provider ?? "?"}/${run.model ?? "?"}`,
  };
}
