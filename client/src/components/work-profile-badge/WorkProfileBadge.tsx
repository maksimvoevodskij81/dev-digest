/* WorkProfileBadge — visible "Work profile" label (+ remap) for work runs and remapped personal runs.
   Renders nothing for personal runs without remap and runs created before the feature. */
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
  const remap = remapText(run);
  // Personal runs show the badge only when a remap happened (AC-23, AC-33).
  if (run.profile !== "work" && !(run.profile === "personal" && remap)) return null;
  const area = run.profile === "personal" ? "personalProfile" : "workProfile";
  const label = remap
    ? t(`${area}.ariaRemap`, { configured: remap.configured, ran: remap.ran })
    : t(`${area}.aria`);
  return (
    <span role="note" aria-label={label} style={box} data-testid="work-profile-badge">
      <strong>{t(`${area}.label`)}</strong>
      {remap && (
        <span className="mono">
          {t(`${area}.remap`, { configured: remap.configured, ran: remap.ran })}
        </span>
      )}
    </span>
  );
}
