import type { EvalPairing } from "@devdigest/shared/contracts/eval-pipeline";

export const METRICS = [
  { key: "recall", label: "recall" },
  { key: "precision", label: "precision" },
  { key: "grounding_pass_rate", label: "grounding" },
] as const;

export const COUNT_KEYS = ["helped", "hurt", "no_effect_pass", "no_effect_fail", "error"] as const;

/** P-41: every lift 0/null and no helped/hurt case. */
export function hasNoChange(p: EvalPairing): boolean {
  const l = p.lift;
  const flat = [l.recall, l.precision, l.grounding_pass_rate].every((v) => v == null || v === 0);
  return flat && p.effects.helped === 0 && p.effects.hurt === 0;
}
