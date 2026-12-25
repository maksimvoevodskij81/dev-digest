"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, TextInput } from "@devdigest/ui";
import { todayLocal, type Period, type PeriodKey } from "./helpers";

/** 1 day / 30 days / custom (two inclusive local dates). Controlled: the parent keeps it in the URL. */
export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const t = useTranslations("agentPerformance.period");
  const pick = (period: PeriodKey) =>
    onChange(period === "custom" ? { period, from: value.from || todayLocal(), to: value.to || todayLocal() } : { period, from: "", to: "" });
  const presets: [PeriodKey, string][] = [["1d", t("d1")], ["30d", t("d30")], ["custom", t("custom")]];
  return (
    <div role="group" aria-label={t("label")} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      {presets.map(([key, label]) => (
        <Button key={key} kind={value.period === key ? "primary" : "secondary"} size="sm" aria-pressed={value.period === key} onClick={() => pick(key)}>
          {label}
        </Button>
      ))}
      {value.period === "custom" && (
        <>
          <TextInput type="date" aria-label={t("from")} value={value.from} onChange={(from) => onChange({ ...value, from })} />
          <TextInput type="date" aria-label={t("to")} value={value.to} onChange={(to) => onChange({ ...value, to })} />
        </>
      )}
    </div>
  );
}
