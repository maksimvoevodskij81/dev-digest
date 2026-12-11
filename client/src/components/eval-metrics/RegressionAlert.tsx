/* Regression banner: one line per alert (metric, drop, version label of the agent prompt or the skill). */
"use client";

import { useTranslations } from "next-intl";
import type { EvalAlert } from "@devdigest/shared/contracts/eval-pipeline";
import { formatPoints } from "./helpers";
import { s } from "./styles";

const METRIC_KEY = {
  recall: "recall",
  precision: "precision",
  grounding_pass_rate: "grounding",
} as const;

export function RegressionAlert({ alerts }: { alerts: EvalAlert[] }) {
  const t = useTranslations("eval");
  if (alerts.length === 0) return null;
  return (
    <div style={s.alerts}>
      {alerts.map((a) => (
        <div key={a.metric} role="alert" style={s.alert}>
          {t("alert.regression", {
            metric: t(`runs.columns.${METRIC_KEY[a.metric]}`),
            points: formatPoints(a.drop),
            // agent runs carry "v7", skill runs "skill v1": show the label as stored, prefixed only when bare
            label: /^\d/.test(a.prompt_version_label) ? `v${a.prompt_version_label}` : a.prompt_version_label,
          })}
        </div>
      ))}
    </div>
  );
}
