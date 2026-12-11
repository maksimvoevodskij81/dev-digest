"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline.js";
import type { EvalOwnerKind } from "@devdigest/shared/contracts/knowledge";
import { useEvalEstimate, useStartEvalRun } from "@/lib/hooks";
import { formatCost } from "../eval-metrics/helpers";
import { canStart, formatDuration, TRIAL_OPTIONS } from "./helpers";
import { s } from "./styles";

export interface EvalRunDialogOwner {
  kind: EvalOwnerKind;
  id: string;
}

export interface EvalRunDialogProps {
  owner: EvalRunDialogOwner;
  hostAgentId?: string;
  caseIds?: string[];
  onStarted: (run: EvalRunSummary) => void;
  onClose: () => void;
}

const FOCUSABLE = 'button:not([disabled]), select:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function EvalRunDialog({ owner, hostAgentId, caseIds, onStarted, onClose }: EvalRunDialogProps) {
  const t = useTranslations("eval.runDialog");
  const [trials, setTrials] = useState(1);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const q = useEvalEstimate(
    owner.kind,
    owner.id,
    { trials, case_ids: caseIds, host_agent_id: hostAgentId },
    true,
  );
  const start = useStartEvalRun(owner.kind, owner.id);
  const est = q.data;
  const ok = canStart({
    estimate: est,
    trials,
    isError: q.isError,
    isFetching: q.isFetching,
    starting: start.isPending,
  });

  // Focus in on open, back to the opener on close; own Esc and Tab containment.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (e: KeyboardEvent) => {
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

  const onStart = () => {
    if (!ok || !est) return;
    start.mutate(
      {
        trials,
        ...(caseIds && caseIds.length > 0 ? { case_ids: caseIds } : {}),
        ...(hostAgentId ? { host_agent_id: hostAgentId } : {}),
        estimate: { cost_usd: est.cost_usd, duration_ms: est.duration_ms, executions: est.executions },
      },
      { onSuccess: (run) => onStarted(run) },
    );
  };

  const dur = est?.duration_ms != null ? formatDuration(est.duration_ms) : null;
  const model = est?.model ?? "";

  return createPortal(
    <div style={s.overlay}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="eval-run-dialog-title" style={s.panel}>
        <h2 id="eval-run-dialog-title" style={s.title}>{t("title")}</h2>

        <label style={s.field}>
          <span>{t("trials")}</span>
          <select value={trials} onChange={(e) => setTrials(Number(e.target.value))}>
            {TRIAL_OPTIONS.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>

        <div aria-live="polite" style={s.rows}>
          {q.isError ? (
            <>
              <span style={s.error}>{t("estimateFailed")}</span>
              <div><Button onClick={() => q.refetch()}>{t("retry")}</Button></div>
            </>
          ) : !est || q.isFetching ? (
            <span style={s.muted}>{t("loading")}</span>
          ) : (
            <>
              <span>
                {owner.kind === "skill"
                  ? t("executionsSkill", { cases: est.cases, trials: est.trials, arms: est.arms, total: est.executions })
                  : t("executionsAgent", { cases: est.cases, trials: est.trials, total: est.executions })}
              </span>
              {est.blocking ? (
                <span style={s.error}>{t(`blocking.${est.blocking.reason}`)}</span>
              ) : (
                <>
                  <div style={s.row}>
                    <span>{t("cost")}</span>
                    <span>{formatCost(est.cost_usd)}</span>
                  </div>
                  <div style={s.row}>
                    <span>{t("duration")}</span>
                    <span>{dur ? t("durationValue", dur) : "-"}</span>
                  </div>
                  <span style={s.muted}>
                    {est.basis.source === "none"
                      ? t("noHistory", { model })
                      : t(est.basis.source === "owner_model" ? "basisOwner" : "basisModel", {
                          count: est.basis.runs_used,
                          model,
                        })}
                  </span>
                </>
              )}
              {est.notices.includes("skill_disabled") && <span style={s.muted}>{t("skillDisabled")}</span>}
            </>
          )}
          {start.isError && <span style={s.error}>{start.error.message}</span>}
        </div>

        <div style={s.actions}>
          <Button kind="secondary" onClick={onClose}>{t("cancel")}</Button>
          <Button kind="primary" onClick={onStart} disabled={!ok}>{t("start")}</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
