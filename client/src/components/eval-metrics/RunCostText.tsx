/* Run cost with a hover hint when the cost is only a lower bound ("≥ $x"). */
"use client";

import { useTranslations } from "next-intl";
import { formatRunCost, type RunCostLike } from "./helpers";

export function RunCostText({ run }: { run: RunCostLike | null | undefined }) {
  const t = useTranslations("eval");
  const partial = run && run.cost_usd == null ? run.cost_partial : null;
  return (
    <span
      // keep "≥ $x" on one line in narrow table cells
      style={{ whiteSpace: "nowrap" }}
      title={partial ? t("runs.costPartialHint", { count: partial.unknown_executions }) : undefined}
    >
      {formatRunCost(run)}
    </span>
  );
}
