/* Run detail body: metrics, run facts, per-case table. Run data is shown as text only. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { EvalRunDetail } from "@devdigest/shared/contracts/eval-pipeline";
import { isSingleArmSkillRun } from "@/lib/eval-selectors";
import { EvalMetricCards, formatCost, formatPct, formatRunCost } from "../eval-metrics";
import { formatApproxDuration, formatDuration, toCaseRows, trialsByArm } from "./helpers";
import { s } from "./styles";

export function EvalRunDetailView({ run }: { run: EvalRunDetail }) {
  const t = useTranslations("eval");
  const [openCase, setOpenCase] = useState<string | null>(null);
  const rows = toCaseRows(run.results);
  const effects = run.case_effects ?? [];
  const est = run.estimate ?? null;
  const host = run.host_agent ?? null;
  const outcomeText = (o: string) => (o === "absent" ? "-" : t(`runs.outcome.${o}`));
  const facts: [string, string][] = [
    [t("runs.columns.model"), run.model],
    [t("runs.columns.promptVersion"), run.prompt_version_label],
    [t("runs.columns.dataset"), `v${run.dataset_version}`],
    [t("runs.detail.trials"), String(run.trials)],
    [t("runs.columns.cost"), formatRunCost(run)],
    [t("runs.detail.duration"), formatDuration(run.duration_ms)],
    [t("runs.detail.invalidCitations"), String(run.metrics.invalid_citations)],
  ];
  const estimateLines: string[] = est
    ? [
        t("runs.estimatedCost", { est: formatCost(est.cost_usd), act: formatRunCost(run) }),
        t("runs.estimatedDuration", { est: formatApproxDuration(est.duration_ms), act: formatApproxDuration(run.duration_ms) }),
      ]
    : [];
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
      {estimateLines.map((l) => (
        <div key={l} style={s.note}>
          {l}
        </div>
      ))}
      {run.cost_usd == null && run.cost_partial && (
        <div style={s.note}>{t("runs.costPartialHint", { count: run.cost_partial.unknown_executions })}</div>
      )}
      {run.owner_kind === "skill" && (
        <div style={s.note}>
          {t("runs.host")}: {host ? (host.name ?? t("runs.hostDeleted")) : "-"}
        </div>
      )}
      {run.skill_disabled_at_start && <div style={s.warn}>{t("runs.skillDisabled")}</div>}
      {isSingleArmSkillRun(run) && (
        <div style={s.note}>
          <strong>{t("runs.singleArm")}</strong>. {t("runs.singleArmNote")}
        </div>
      )}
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
      {effects.length > 0 && (
        <section>
          <h3 style={s.h3}>{t("runs.caseEffects.title")}</h3>
          <table style={s.table}>
            <thead>
              <tr>
                {["case", "with", "without", "effect"].map((k) => (
                  <th key={k} style={s.th}>
                    {t(`runs.caseEffects.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {effects.map((e) => (
                <tr key={e.case_id}>
                  <td style={s.td}>
                    <button type="button" style={s.link} aria-expanded={openCase === e.case_id} onClick={() => setOpenCase(openCase === e.case_id ? null : e.case_id)}>
                      {e.case_name}
                    </button>
                  </td>
                  <td style={s.td}>{outcomeText(e.with)}</td>
                  <td style={s.td}>{outcomeText(e.without)}</td>
                  <td style={s.td}>{t(`runs.effect.${e.effect}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {openCase && (
        <section aria-label={t("runs.caseEffects.sideBySide")}>
          <h3 style={s.h3}>{t("runs.caseEffects.sideBySide")}</h3>
          {trialsByArm(run.results, openCase).map((tr) => (
            <div key={tr.trial} style={{ marginBottom: 10 }}>
              <div style={s.metaLabel}>
                {t("runs.caseEffects.trial")} {tr.trial}
              </div>
              <div style={s.sideBySide}>
                {(["with", "without"] as const).map((arm) => {
                  const r = tr[arm];
                  return (
                    <div key={arm} data-testid={`arm-${arm}`}>
                      <div style={s.metaLabel}>{t(`runs.arm.${arm}`)}</div>
                      {r ? (
                        <div>
                          <div>{r.error ? `${t("runs.outcome.error")}: ${r.error}` : t(`runs.outcome.${r.pass ? "pass" : "fail"}`)}</div>
                          <div>
                            {t("evalsTab.resultLine", { expected: r.expectations.filter((x) => x.kind === "must_find").length, got: r.findings.length })}
                          </div>
                          <div>
                            {t("runs.columns.recall")} {formatPct(r.recall)} · {t("runs.columns.precision")} {formatPct(r.precision)}
                          </div>
                        </div>
                      ) : (
                        <div>-</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
