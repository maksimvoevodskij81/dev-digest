/* Metric cards for the latest full run: recall, precision, citation accuracy
   (grounding), cases passed x/y. Deltas are against the previous comparable run. */
"use client";

import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline";
import { deltaTone, formatCasesPassed, formatDelta, formatPct } from "./helpers";
import { s } from "./styles";

export interface EvalMetricDeltas {
  recall: number | null;
  precision: number | null;
  grounding_pass_rate: number | null;
}

export function EvalMetricCards({
  run,
  deltas,
}: {
  run: EvalRunSummary | null;
  deltas: EvalMetricDeltas | null;
}) {
  const t = useTranslations("eval");
  const m = run?.metrics ?? null;
  const cards: { key: string; label: string; value: string; delta: number | null | undefined }[] = [
    { key: "recall", label: t("dashboard.metrics.recall"), value: formatPct(m?.recall), delta: deltas?.recall },
    { key: "precision", label: t("dashboard.metrics.precision"), value: formatPct(m?.precision), delta: deltas?.precision },
    {
      key: "citation",
      label: t("dashboard.metrics.citationAccuracy"),
      value: formatPct(m?.grounding_pass_rate),
      delta: deltas?.grounding_pass_rate,
    },
    {
      key: "cases",
      label: t("runs.columns.casesPassed"),
      value: formatCasesPassed(m?.cases_passed, m?.cases_total),
      delta: undefined,
    },
  ];
  return (
    <div style={s.grid}>
      {cards.map((c) => (
        <div key={c.key} style={s.card} aria-label={c.label}>
          <div style={s.label}>{c.label}</div>
          <div style={s.value}>
            <span>{c.value}</span>
            {c.delta !== undefined && (
              <span style={s.delta(deltaTone(c.delta))} data-testid={`delta-${c.key}`}>
                {formatDelta(c.delta)}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
