/* WorkProfileBadge — visible "Work profile" label (+ remap) for work runs.
   Renders nothing for personal runs and runs created before the feature. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { remapText, type WorkProfileRun } from "./helpers";

const box: React.CSSProperties = {
  display: "inline-flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 6,
  fontSize: 12,
  color: "var(--text-primary)",
  background: "var(--bg-elevated)",
  border: "1px solid var(--border-strong)",
  borderRadius: 6,
  padding: "1px 6px",
};

export function WorkProfileBadge(run: WorkProfileRun) {
  const t = useTranslations("runs");
  if (run.profile !== "work") return null;
  const remap = remapText(run);
  const label = remap
    ? t("workProfile.ariaRemap", { configured: remap.configured, ran: remap.ran })
    : t("workProfile.aria");
  return (
    <span role="note" aria-label={label} style={box} data-testid="work-profile-badge">
      <strong>{t("workProfile.label")}</strong>
      {remap && (
        <span className="mono">
          {t("workProfile.remap", { configured: remap.configured, ran: remap.ran })}
        </span>
      )}
    </span>
  );
}
