"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalCallout as EvalCalloutData, EvalCalloutCase } from "@devdigest/shared/contracts/eval-pipeline.js";
import { formatPercent, formatPoints } from "./helpers";
import { s } from "./styles";

export interface EvalCalloutProps {
  callout: EvalCalloutData | null | undefined;
  onOpenCompare: (baseRunId: string, headRunId: string) => void;
}

export function EvalCallout({ callout, onOpenCompare }: EvalCalloutProps) {
  const t = useTranslations("eval");
  if (!callout) return null;

  const headline = renderHeadline(callout, t);
  const groups: Array<{ key: "regressed" | "fixed" | "errored"; items: EvalCalloutCase[] }> = [
    { key: "regressed", items: callout.regressed },
    { key: "fixed", items: callout.fixed },
    { key: "errored", items: callout.errored },
  ];
  const baseRunId = callout.base_run_id;

  return (
    <div role="status" aria-live="polite" style={s.root}>
      <div style={s.head}>
        <span style={s.label}>{t("callout.label")}</span>
        {baseRunId ? (
          <Button size="sm" onClick={() => onOpenCompare(baseRunId, callout.head_run_id)}>
            {t("callout.openCompare")}
          </Button>
        ) : null}
      </div>
      {headline ? <div style={s.headline}>{headline}</div> : null}
      {callout.config_changes.length > 0 ? (
        <ul style={s.list}>
          {callout.config_changes.map((c) => (
            <li key={c.field} style={s.muted}>
              {t("callout.configChange", { field: c.field, base: c.base, head: c.head })}
            </li>
          ))}
        </ul>
      ) : null}
      {groups.map(({ key, items }) =>
        items.length > 0 || callout.more[key] > 0 ? (
          <div key={key} style={s.group}>
            <span style={s.groupLabel}>{t(`callout.${key}`)}:</span>
            {items.map((c) => (
              <span key={c.case_id}>{c.case_name}</span>
            ))}
            {callout.more[key] > 0 ? (
              <span style={s.muted}>{t("callout.more", { count: callout.more[key] })}</span>
            ) : null}
          </div>
        ) : null,
      )}
    </div>
  );
}

type T = ReturnType<typeof useTranslations>;

function renderHeadline(c: EvalCalloutData, t: T): string | null {
  if (c.kind === "flat") return t("callout.flat");
  if (c.kind === "dataset_changed") {
    return t("callout.datasetChanged", { base: c.dataset.base ?? "-", head: c.dataset.head });
  }
  if (c.kind === "moved" && c.metric && c.delta !== null) {
    return t("callout.moved", {
      metric: t(`callout.metric.${c.metric}`),
      direction: c.direction ?? (c.delta >= 0 ? "up" : "down"),
      points: formatPoints(c.delta),
      base: formatPercent(c.base_value),
      head: formatPercent(c.head_value),
      baseLabel: c.base_label ?? "-",
      headLabel: c.head_label,
    });
  }
  return null;
}
