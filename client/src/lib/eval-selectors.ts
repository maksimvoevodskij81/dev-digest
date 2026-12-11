/* eval-selectors.ts — pure selectors over `overview.history` (newest first). Skill runs from
   before eval parity have no `arms` (= one arm) and no `pairing`; they never count as paired. */
import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline";

const isFinished = (r: EvalRunSummary) => r.status === "done" || r.status === "partial";

/** A run that really compared with vs without the skill. */
const isPaired = (r: EvalRunSummary) => r.owner_kind === "skill" && r.arms === 2 && !!r.pairing;

/** Legacy / single-arm skill run: has no with/without comparison. */
export function isSingleArmSkillRun(run: EvalRunSummary): boolean {
  return run.owner_kind === "skill" && run.arms !== 2;
}

/** Latest finished FULL-scope paired run (the lift headline, P-40/P-41). */
export function latestFinishedFullPaired(history: readonly EvalRunSummary[]): EvalRunSummary | null {
  return history.find((r) => isFinished(r) && r.scope === "full" && isPaired(r)) ?? null;
}

/** Latest finished paired run of any scope (P-42 rows). */
export function latestFinishedPaired(history: readonly EvalRunSummary[]): EvalRunSummary | null {
  return history.find((r) => isFinished(r) && isPaired(r)) ?? null;
}
