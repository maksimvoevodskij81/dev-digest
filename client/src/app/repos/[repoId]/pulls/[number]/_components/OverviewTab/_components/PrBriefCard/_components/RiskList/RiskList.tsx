"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Risk } from "@devdigest/shared/contracts/brief.js";
import { SEVERITY_STYLE } from "../../constants";
import { s } from "../../styles";

interface RiskListProps {
  risks: Risk[];
  /** The card resolves the path and the line (first review-focus line or null). */
  onOpenFile: (file: string) => void;
}

/** Plain text only: every model string is a text node. */
export function RiskList({ risks, onOpenFile }: RiskListProps) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState<Set<number>>(new Set());
  const baseId = React.useId();
  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(i)) next.add(i);
      return next;
    });

  return (
    <section>
      <h3 style={s.sectionTitle}>{t("risk.title")}</h3>
      {risks.length === 0 ? (
        <div style={s.muted}>{t("noRisks")}</div>
      ) : (
        <ul style={{ ...s.list, marginTop: 8 }}>
          {risks.map((r, i) => {
            const sev = SEVERITY_STYLE[r.severity];
            const panelId = `${baseId}-${i}`;
            const expanded = open.has(i);
            return (
              <li key={i} style={s.riskItem}>
                <div style={s.riskHead}>
                  <span style={s.sevLabel(sev.c, sev.bg)}>{t(`severity.${r.severity}`)}</span>
                  <button
                    type="button"
                    style={s.chevronBtn}
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    onClick={() => toggle(i)}
                  >
                    {r.title}
                  </button>
                </div>
                {expanded && (
                  <p id={panelId} style={s.explanation}>
                    {r.explanation}
                  </p>
                )}
                {r.file_refs.length > 0 && (
                  <div style={s.files}>
                    {r.file_refs.map((f) => (
                      <button
                        key={f}
                        type="button"
                        style={s.linkBtn}
                        aria-label={t("openFile", { file: f })}
                        onClick={() => onOpenFile(f)}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
