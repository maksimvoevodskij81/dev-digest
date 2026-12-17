"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Textarea } from "@devdigest/ui";
import { formatBytes, lintWorkflow, RUNNER_ENTRY } from "../../helpers";
import type { Wizard } from "../../useExportWizard";
import { s } from "../../styles";

export function PreviewStep({ w }: { w: Wizard }) {
  const t = useTranslations("ci.exportWizard");
  const [selected, setSelected] = useState<string | null>(null);

  if (w.status === "loading" || w.status === "idle") return <div style={s.body}>{t("installStep.loading")}</div>;
  if (w.status === "error" || !w.meta) {
    return (
      <div role="alert" style={{ ...s.body, ...s.error }}>
        <span>{t("installStep.previewError")}</span>
        {w.previewError && <span>{w.previewError}</span>}
      </div>
    );
  }

  const wfPath = w.meta.workflow_path;
  const current = selected ?? wfPath;
  const warnings = lintWorkflow(w.workflowText, w.postAs);
  const file = w.files.find((f) => f.path === current);
  const isWorkflow = current === wfPath;

  return (
    <div style={s.body}>
      <span style={s.label}>{t("filesToCreate")}</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {w.files.map((f) => (
          <button key={f.path} type="button" style={s.fileBtn} onClick={() => setSelected(f.path)} aria-pressed={f.path === current}>
            <span className="mono">{f.path}</span>
            {f.path === wfPath ? <Badge>{w.edited ? t("preview.editedBadge") : t("editable")}</Badge> : <Badge>{t("preview.readOnly")}</Badge>}
            {f.path === RUNNER_ENTRY && <span style={s.hint}>{formatBytes(w.meta!.runner_bytes)}</span>}
          </button>
        ))}
      </div>

      {isWorkflow ? (
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={s.label}>{t("preview.workflowLabel")}</span>
          <Textarea value={w.workflowText} onChange={w.editWorkflow} rows={14} mono />
        </label>
      ) : (
        file && <pre className="mono" style={s.pre}>{file.contents}</pre>
      )}

      {warnings.length > 0 && (
        <div role="alert" style={s.warn}>
          <strong>{t("preview.securityWarningTitle")}</strong>
          {warnings.map((r) => (
            <span key={r}>{t(`preview.securityWarning.${r}`)}</span>
          ))}
        </div>
      )}
    </div>
  );
}
