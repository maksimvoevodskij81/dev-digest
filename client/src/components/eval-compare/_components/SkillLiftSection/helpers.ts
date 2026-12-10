/* Pure helpers for the compare skill-lift section. */
import type { EvalCompareSkill, EvalPairingLift } from "@devdigest/shared/contracts/eval-pipeline.js";
import { formatDelta } from "../../../eval-metrics/helpers";

export type LiftKey = "recall" | "precision" | "grounding_pass_rate";

export const LIFT_ROWS: ReadonlyArray<{ key: LiftKey; label: "recall" | "precision" | "citationAccuracy" }> = [
  { key: "recall", label: "recall" },
  { key: "precision", label: "precision" },
  { key: "grounding_pass_rate", label: "citationAccuracy" },
];

/** Lift of one side as a signed pts string; a single-arm side (null lift) -> "-". */
export function liftText(lift: EvalPairingLift | null | undefined, key: LiftKey): string {
  return lift ? formatDelta(lift[key]) : "-";
}

export function deltaText(skill: EvalCompareSkill, key: LiftKey): string {
  return formatDelta(skill.lift_deltas[key]);
}

/** True when a side has no with/without pair (older single-arm run). */
export function hasSingleArmSide(skill: EvalCompareSkill): boolean {
  return !skill.base_lift || !skill.head_lift;
}

