"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@devdigest/ui";
import { POST_MODES, TRIGGERS } from "../../constants";
import type { Wizard } from "../../useExportWizard";
import { s } from "../../styles";

export function ConfigureStep({ w }: { w: Wizard }) {
  const t = useTranslations("ci.exportWizard");
  const toggle = (id: (typeof TRIGGERS)[number], on: boolean) => {
    const next = on ? [...w.triggers, id] : w.triggers.filter((x) => x !== id);
    if (next.length > 0) w.setTriggers(next); // AC-9: the last trigger cannot be unticked
  };
  return (
    <div style={s.body}>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        <legend style={s.label}>{t("triggerLabel")}</legend>
        {TRIGGERS.map((id) => (
          <Checkbox key={id} checked={w.triggers.includes(id)} onChange={(on) => toggle(id, on)} label={t(`configure.triggers.${id}`)} />
        ))}
        {w.triggers.length === 1 && <span style={s.hint}>{t("configure.atLeastOne")}</span>}
      </fieldset>

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        <legend style={s.label}>{t("postResultsLabel")}</legend>
        {POST_MODES.map((m) => (
          <label key={m.value} style={s.row}>
            <input type="radio" name="post_as" checked={w.postAs === m.value} onChange={() => w.setPostAs(m.value)} />
            {t(m.labelKey)}
          </label>
        ))}
      </fieldset>
      {w.status === "loading" && <span style={s.hint}>{t("generating")}</span>}
      {w.status === "error" && (
        <div role="alert" style={s.error}>{w.previewError ?? t("installStep.previewError")}</div>
      )}
    </div>
  );
}
