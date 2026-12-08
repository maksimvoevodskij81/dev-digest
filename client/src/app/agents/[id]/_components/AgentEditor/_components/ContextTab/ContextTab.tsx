/* ContextTab — project documents attached to this agent. Thin wrapper: the shared
   picker owns the checkboxes, the Save button and the repo scoping. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ProjectDocsPicker } from "../../../../../../../components/project-docs-picker";

export function ContextTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents");
  return (
    <div>
      <h2 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>{t("editor.context.title")}</h2>
      <p style={{ margin: "4px 0 12px", color: "var(--text-dim, inherit)", fontSize: 13 }}>
        {t("editor.context.hint")}
      </p>
      <ProjectDocsPicker ownerKind="agent" ownerId={agentId} />
    </div>
  );
}
