/* Run detail body: metrics, run facts, per-case table. Run data is shown as text only. */
"use client";

import { useTranslations } from "next-intl";
import type { EvalRunDetail } from "@devdigest/shared/contracts/eval-pipeline";
import { EvalMetricCards, formatCost, formatPct } from "../eval-metrics";
import { formatDuration, toCaseRows } from "./helpers";
import { s } from "./styles";

export function EvalRunDetailView({ run }: { run: EvalRunDetail }) {
  const t = useTranslations("eval");
  const rows = toCaseRows(run.results);
  const facts: [string, string][] = [
    [t("runs.columns.model"), run.model],
    [t("runs.columns.promptVersion"), run.prompt_version_label],
    [t("runs.columns.dataset"), `v${run.dataset_version}`],
    [t("runs.detail.trials"), String(run.trials)],
    [t("runs.columns.cost"), formatCost(run.cost_usd)],
    [t("runs.detail.duration"), formatDuration(run.duration_ms)],
    [t("runs.detail.invalidCitations"), String(run.metrics.invalid_citations)],
  ];
  return (
    <div>
      {/* polite live region: status changes are announced while the run is polled */}
      <div aria-live="polite" role="status">
        {t(`runs.status.${run.status}`)}
      </div>
      {run.error && <div style={s.err}>{run.error}</div>}
      <div style={{ marginTop: 12 }}>
        <EvalMetricCards run={run} deltas={null} />
      </div>
      <div style={s.meta}>
        {facts.map(([k, v]) => (
          <div key={k}>
            <div style={s.metaLabel}>{k}</div>
            <div>{v}</div>
          </div>
        ))}
      </div>
      <table style={s.table}>
        <thead>
          <tr>
            {[
              t("caseEditor.nameLabel"),
              t("runs.columns.status"),
              t("runs.detail.expectedVsGot"),
              t("runs.columns.recall"),
              t("runs.columns.precision"),
              t("runs.detail.invalidCitations"),
              t("runs.detail.matched"),
            ].map((h, i) => (
              <th key={i} style={s.th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.case_id}>
              <td style={s.td}>{r.case_name}</td>
              <td style={s.td}>
                {t(`runs.outcome.${r.outcome}`)}
                {r.error && <div style={s.err}>{r.error}</div>}
              </td>
              <td style={s.td}>{t("evalsTab.resultLine", { expected: r.expectedMustFind, got: r.got })}</td>
              <td style={s.td}>{formatPct(r.recall)}</td>
              <td style={s.td}>{formatPct(r.precision)}</td>
              <td style={s.td}>{r.invalidCitations}</td>
              <td style={s.td}>{r.matched}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
