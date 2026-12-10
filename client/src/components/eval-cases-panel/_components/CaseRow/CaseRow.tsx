/* One eval case row (AC-23): status icon + text, name, one-line result, label, actions. */
"use client";

import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import type { EvalCaseDetail, EvalSkillEffect } from "@devdigest/shared/contracts/eval-pipeline";
import { caseLabel, caseRowState } from "../../helpers";
import { s } from "./styles";

export interface CaseRowProps {
  item: EvalCaseDetail;
  /** Starting a run is not possible now (active run, no host agent, ...). */
  runDisabled: boolean;
  running: boolean;
  /** Skill rows: with vs without effect from the latest paired run. */
  effect?: EvalSkillEffect | null;
  confirming: boolean;
  onRun: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onConfirm: () => void;
}

export function CaseRow({ item, runDisabled, running, effect, confirming, onRun, onEdit, onDelete, onConfirm }: CaseRowProps) {
  const t = useTranslations("eval");
  const state = caseRowState(item);
  const label = caseLabel(item);
  const r = item.last_result;
  const statusText = state === "never" || state === "draft" ? t("evalsTab.neverRun") : t(`runs.outcome.${state}`);
  const I = state === "pass" ? Icon.CheckCircle : state === "fail" || state === "error" ? Icon.XCircle : Icon.Dot;
  const tone = state === "pass" ? "var(--ok)" : state === "fail" || state === "error" ? "var(--danger, #e5484d)" : "var(--text-secondary)";

  return (
    <li style={s.row}>
      <span style={{ ...s.icon, color: tone }} role="img" aria-label={statusText}>
        <I size={18} />
      </span>
      <div style={s.main}>
        <div style={s.name} className="mono">
          {item.name}
        </div>
        <div style={s.sub}>
          {state === "draft" && <strong>{t("evalsTab.draft")} · </strong>}
          {r ? t("evalsTab.resultLine", { expected: r.expected_must_find, got: r.got_findings }) : t("evalsTab.neverRun")}
          {r?.error && <span style={s.err}> · {r.error}</span>}
        </div>
      </div>
      {effect && (
        <span style={s.label} data-testid="case-effect">
          {t(`runs.effect.${effect}`)}
        </span>
      )}
      {label && (
        <span style={s.label} className="mono">
          {label}
        </span>
      )}
      <div style={s.actions}>
        {state === "draft" ? (
          <Button kind="secondary" size="sm" icon="Check" disabled={confirming} onClick={onConfirm}>
            {t("evalsTab.confirm")}
          </Button>
        ) : (
          <Button
            kind="ghost"
            size="sm"
            icon="Play"
            disabled={runDisabled}
            aria-label={`${t("evalsTab.run")} ${item.name}`}
            onClick={onRun}
          >
            {running ? t("evalsTab.running") : ""}
          </Button>
        )}
        <Button kind="ghost" size="sm" icon="Edit" aria-label={`${t("evalsTab.edit")} ${item.name}`} onClick={onEdit} />
        <Button kind="ghost" size="sm" icon="Trash" aria-label={`${t("evalsTab.delete")} ${item.name}`} onClick={onDelete} />
      </div>
    </li>
  );
}
