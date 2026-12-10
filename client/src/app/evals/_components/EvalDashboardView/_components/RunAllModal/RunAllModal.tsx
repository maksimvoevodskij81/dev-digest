/* Run all evals dialog: server plan (rows, skip reasons, totals), confirm, per-owner result.
   Portaled to document.body with its own Esc and focus handling (client INSIGHTS: modals in lists). */
"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalRunAllResult } from "@devdigest/shared/contracts/eval-pipeline";
import { evalErrorCode, useConfirmRunAll, useRunAllPlan } from "../../../../../../lib/hooks/eval";
import { formatCost } from "../../../../../../components/eval-metrics";
import { EvalRunDetail } from "../../../../../../components/eval-run-detail";
import { formatApproxDuration } from "../../../../../../components/eval-run-detail/helpers";
import { canConfirmRunAll } from "../../helpers";
import { s as ds } from "../../styles";
import { s } from "./styles";

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export function RunAllModal({ onClose }: { onClose: () => void }) {
  const t = useTranslations("eval");
  const plan = useRunAllPlan(true);
  const confirm = useConfirmRunAll();
  const [result, setResult] = useState<EvalRunAllResult | null>(null);
  const [detailRunId, setDetailRunId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const detailOpen = useRef(false);
  detailOpen.current = detailRunId !== null;

  // Focus in on open, back to the opener on close; own Esc and Tab containment.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (detailOpen.current) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === "Tab" && panelRef.current) {
        const els = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (els.length === 0) return;
        const first = els[0]!;
        const last = els[els.length - 1]!;
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !panelRef.current.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !panelRef.current.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, []);

  const data = plan.data;
  const ok = !!data && !result && !confirm.isPending && canConfirmRunAll(data);
  const reasonText = (reason: string | null) => (reason ? t(`runDialog.blocking.${reason}`) : "");

  const onConfirm = () => {
    if (!ok) return;
    confirm.mutate(undefined, { onSuccess: (res) => setResult(res) });
  };

  const conflict = confirm.isError && (confirm.error.status === 409 || evalErrorCode(confirm.error) === "batch_active");
  const costText = data
    ? data.totals.cost_usd == null
      ? "-"
      : data.totals.cost_complete
        ? t("runAll.totals.cost", { amount: formatCost(data.totals.cost_usd) })
        : t("runAll.totals.costAtLeast", {
            amount: formatCost(data.totals.cost_usd),
            count: data.totals.owners_without_history,
          })
    : "";

  const columns = ["kind", "name", "host", "executions", "cost", "action"] as const;

  return createPortal(
    <>
      <div style={s.overlay}>
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="run-all-title" style={s.panel}>
          <h2 id="run-all-title" style={s.title}>{t("runAll.title")}</h2>

          <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {plan.isError ? (
              <>
                <span style={s.error}>{t("dashboard.loading")}</span>
                <div><Button onClick={() => plan.refetch()}>{t("runDialog.retry")}</Button></div>
              </>
            ) : !data ? (
              <span style={s.muted}>{t("dashboard.loading")}</span>
            ) : result ? (
              <table style={ds.table}>
                <thead>
                  <tr>
                    <th style={ds.th}>{t("runAll.columns.name")}</th>
                    <th style={ds.th}>{t("batch.outcome")}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr key={`${r.owner_kind}:${r.owner_id}`}>
                      <td style={ds.td}>{r.owner_name}</td>
                      <td style={ds.td}>
                        {t(`runAll.result.${r.outcome}`)}
                        {r.outcome !== "queued" && (r.message || r.reason) ? `: ${r.message ?? reasonText(r.reason)}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <>
                {data.totals.owners_to_start === 0 && <strong>{t("runAll.nothing")}</strong>}
                <table style={ds.table}>
                  <thead>
                    <tr>
                      {columns.map((k) => (
                        <th key={k} style={ds.th}>{t(`runAll.columns.${k}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={`${r.owner_kind}:${r.owner_id}`}>
                        <td style={ds.td}>{t(`runAll.kind.${r.owner_kind}`)}</td>
                        <td style={ds.td}>{r.owner_name}</td>
                        <td style={ds.td}>{r.host_agent?.name ?? "-"}</td>
                        <td style={ds.td}>{r.action === "start" ? (r.estimate?.executions ?? "-") : "-"}</td>
                        <td style={ds.td}>
                          {r.action === "start"
                            ? r.estimate && r.estimate.basis.source !== "none"
                              ? formatCost(r.estimate.cost_usd)
                              : t("runAll.noHistory")
                            : "-"}
                        </td>
                        <td style={ds.td}>
                          {r.action === "start" ? (
                            t("runAll.start")
                          ) : (
                            <>
                              {t("runAll.skip")}: {reasonText(r.reason)}
                              {r.reason === "run_active" && r.active_run_id && (
                                <>
                                  {" "}
                                  <button type="button" style={ds.link} onClick={() => setDetailRunId(r.active_run_id)}>
                                    {t("runAll.openActiveRun")}
                                  </button>
                                </>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={s.totals}>
                  <span>{t("runAll.totals.owners", { count: data.totals.owners_to_start })}</span>
                  <span>{t("runAll.totals.executions", { count: data.totals.executions })}</span>
                  <span>{costText}</span>
                  <span>
                    {data.totals.duration_ms == null
                      ? "-"
                      : t("runAll.totals.duration", { value: formatApproxDuration(data.totals.duration_ms) })}
                  </span>
                </div>
                <span style={s.muted}>{t("runAll.limit", { max: data.max_executions })}</span>
                {data.totals.executions > data.max_executions && (
                  <span role="alert" style={s.error}>
                    {t("runAll.overLimit", { total: data.totals.executions, max: data.max_executions })}
                  </span>
                )}
              </>
            )}
            {conflict && <span role="alert" style={s.error}>{t("runAll.conflict")}</span>}
            {confirm.isError && !conflict && <span role="alert" style={s.error}>{confirm.error.message}</span>}
          </div>

          <div style={s.actions}>
            <Button kind="secondary" onClick={onClose}>{t("runAll.cancel")}</Button>
            {!result && (
              <Button kind="primary" onClick={onConfirm} disabled={!ok}>{t("runAll.confirm")}</Button>
            )}
          </div>
        </div>
      </div>
      {detailRunId && (
        <div style={s.detailLayer}>
          <EvalRunDetail runId={detailRunId} onClose={() => setDetailRunId(null)} />
        </div>
      )}
    </>,
    document.body,
  );
}
