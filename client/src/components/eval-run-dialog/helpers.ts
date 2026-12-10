import type { EvalRunEstimate } from "@devdigest/shared/contracts/eval-pipeline.js";

export const TRIAL_OPTIONS = [1, 2, 3, 4, 5] as const;

/** ms -> whole minutes + remaining seconds (rounded to the nearest second). */
export function formatDuration(ms: number): { min: number; sec: number } {
  const total = Math.max(0, Math.round(ms / 1000));
  return { min: Math.floor(total / 60), sec: total % 60 };
}

export interface CanStartInput {
  estimate: EvalRunEstimate | undefined;
  trials: number;
  /** Request failed or still in flight (initial load or refetch). */
  isError: boolean;
  isFetching: boolean;
  starting: boolean;
}

/** SA-1: Start only for a loaded, unblocked estimate that matches the current trials. */
export function canStart({ estimate, trials, isError, isFetching, starting }: CanStartInput): boolean {
  if (starting || isError || isFetching || !estimate) return false;
  if (estimate.trials !== trials) return false;
  if (estimate.blocking) return false;
  return estimate.executions >= 1;
}
