/* ProjectContextTrace — Prompt Assembly block for Project Context: total tokens
   of attached docs and one row per resolved doc (path, type, origin, tokens,
   status, skip reason). Attached rows expand to the exact stored text, shown as
   plain text in a <pre> (no Markdown, no resource loading). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ResolvedProjectDoc } from "@devdigest/shared/contracts/project-context";
import { s as drawer } from "../../../../styles";
import { totals } from "./helpers";
import { s } from "./styles";

export function ProjectContextTrace({ docs, color }: { docs: ResolvedProjectDoc[]; color: string }) {
  const t = useTranslations("runs");
  const [open, setOpen] = React.useState<Record<string, boolean>>({});
  const sum = totals(docs);
  return (
    <div style={drawer.promptRow} data-testid="project-context-trace">
      <div style={s.head}>
        <span style={drawer.promptDot(color)} />
        <span style={s.label}>{t("trace.prompt.specs")}</span>
        <span style={s.total}>{t("trace.projectContext.total", { count: sum.tokens })}</span>
      </div>
      <div style={s.list}>
        {docs.map((d, i) => {
          const key = `${i}:${d.path}`;
          const expanded = !!open[key];
          return (
            <div key={key} data-testid="project-context-row">
              <div style={s.row}>
                <span className="mono" style={s.path}>
                  {d.path}
                </span>
                <span style={s.meta}>{d.type}</span>
                <span style={s.meta}>{d.origin.name}</span>
                <span style={s.meta}>{t("trace.projectContext.tokens", { count: d.tokens })}</span>
                <span style={d.status === "skipped" ? s.skipped : s.meta}>
                  {t(`trace.projectContext.status.${d.status}`)}
                </span>
                {d.reason && <span style={s.skipped}>{t(`trace.projectContext.reason.${d.reason}`)}</span>}
                {d.status === "attached" && d.text != null && (
                  <button
                    type="button"
                    style={s.toggle}
                    aria-expanded={expanded}
                    aria-label={t(expanded ? "trace.projectContext.closeDoc" : "trace.projectContext.openDoc", {
                      path: d.path,
                    })}
                    onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))}
                  >
                    {t(expanded ? "trace.projectContext.close" : "trace.projectContext.open")}
                  </button>
                )}
              </div>
              {expanded && d.text != null && (
                <pre className="mono" style={s.pre}>
                  {d.text}
                </pre>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
