import type { RiskSeverity } from "@devdigest/shared/contracts/brief.js";

/** Local severity map: reuses the kit severity colours, no edit to @devdigest/ui. */
export const SEVERITY_STYLE: Record<RiskSeverity, { c: string; bg: string }> = {
  high: { c: "var(--crit)", bg: "var(--crit-bg)" },
  medium: { c: "var(--warn)", bg: "var(--warn-bg)" },
  low: { c: "var(--sugg)", bg: "var(--sugg-bg)" },
};
