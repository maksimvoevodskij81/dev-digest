/* ProjectContextSection — "Project context to use" on the skill Config tab. Separate from the
   versioned form: attachments are saved by the picker via PUT /skills/:id/project-context and
   never create a skill version (AC-18). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ProjectDocsPicker } from "../../../../../../../components/project-docs-picker";

export function ProjectContextSection({ skillId }: { skillId: string }) {
  const t = useTranslations("skills");
  return (
    <section aria-labelledby="skill-project-context-heading" style={{ marginTop: 32 }}>
      <h2 id="skill-project-context-heading" style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>
        {t("detail.projectContext.heading")}
      </h2>
      <p style={{ fontSize: 13, color: "var(--text-secondary)", margin: "4px 0 12px" }}>
        {t("detail.projectContext.hint")}
      </p>
      <ProjectDocsPicker ownerKind="skill" ownerId={skillId} />
    </section>
  );
}
