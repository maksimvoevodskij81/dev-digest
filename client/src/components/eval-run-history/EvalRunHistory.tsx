/* Run history table (design 03): newest first, pick at most two runs, Compare at exactly two. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline";
import { isSingleArmSkillRun } from "@/lib/eval-selectors";
import { formatCasesPassed, formatCost, formatPct } from "../eval-metrics";
import { MAX_SELECTED, formatRanAt, orderForCompare, toggleSelection } from "./helpers";
import { s } from "./styles";

export function EvalRunHistory({
  runs,
  onOpen,
  onCompare,
}: {
  runs: EvalRunSummary[];
  onOpen?: (runId: string) => void;
  /** base = older run, head = newer run. */
  onCompare?: (baseId: string, headId: string) => void;
}) {
  const t = useTranslations("eval");
  const [selected, setSelected] = useState<string[]>([]);
  const pair = orderForCompare(runs, selected);
  const c = (k: string) => t(`runs.columns.${k}`);

  return (
    <div>
      <div style={s.head}>
        <span style={s.hint}>{t("runs.selectHint")}</span>
        <Button
          kind="primary"
          size="sm"
          disabled={!pair}
          onClick={() => pair && onCompare?.(pair[0], pair[1])}
        >
          {t("runs.compare")}
        </Button>
      </div>
      {runs.length === 0 ? (
        <div style={s.empty}>{t("runs.none")}</div>
      ) : (
        <table style={s.table}>
          <thead>
            <tr>
              <th style={s.th} />
              {["ranAt", "promptVersion", "model", "dataset", "scope", "status", "recall", "precision", "grounding", "casesPassed", "cost"].map((k) => (
                <th key={k} style={s.th}>
                  {c(k)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => {
              const isSel = selected.includes(r.id);
              const blocked = !isSel && selected.length >= MAX_SELECTED;
              const ranAt = formatRanAt(r.started_at);
              return (
                <tr key={r.id}>
                  <td style={s.td}>
                    <input
                      type="checkbox"
                      checked={isSel}
                      disabled={blocked}
                      aria-label={`${t("runs.compare")} ${ranAt}`}
                      onChange={() => setSelected((cur) => toggleSelection(cur, r.id))}
                    />
                  </td>
                  <td style={s.td} className="mono">
                    <button type="button" style={s.link} onClick={() => onOpen?.(r.id)}>
                      {ranAt}
                    </button>
                  </td>
                  <td style={s.td}>{r.prompt_version_label}</td>
                  <td style={s.td}>{r.model}</td>
                  <td style={s.td}>v{r.dataset_version}</td>
                  <td style={s.td}>{t(`runs.scope.${r.scope}`)}
                    {isSingleArmSkillRun(r) && <div style={s.note}>{t("runs.singleArm")}</div>}
                  </td>
                  <td style={s.td}>{t(`runs.status.${r.status}`)}</td>
                  <td style={s.td}>{formatPct(r.metrics.recall)}</td>
                  <td style={s.td}>{formatPct(r.metrics.precision)}</td>
                  <td style={s.td}>{formatPct(r.metrics.grounding_pass_rate)}</td>
                  <td style={s.td}>{formatCasesPassed(r.metrics.cases_passed, r.metrics.cases_total)}</td>
                  <td style={s.td}>{formatCost(r.cost_usd)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
