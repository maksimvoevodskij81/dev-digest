/* PreviewTab — the skill body rendered as Markdown, as the reviewing agent receives it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Markdown } from "@devdigest/ui";
import { estimateTokens } from "../../../../../../../lib/tokens";
import { s } from "./styles";

export function PreviewTab({ body }: { body: string }) {
  const t = useTranslations("skills");
  return (
    <div style={s.wrap}>
      <div style={s.head}>
        <span style={s.hint}>{t("previewTab.hint")}</span>
        <Badge color="var(--text-muted)">{t("panel.tokens", { count: estimateTokens(body) })}</Badge>
      </div>
      <div style={s.body}>{body.trim() ? <Markdown>{body}</Markdown> : t("previewTab.empty")}</div>
    </div>
  );
}
