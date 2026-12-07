/* SkillsPromptBlock — the trace's skills prompt segment: header with a
   ≈token badge for this block only, then one collapsible sub-block per
   `### name (vN)` skill (in prompt order). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import { estimateTokens } from "@/lib/tokens";
import { s as drawer } from "../../../../styles";
import { PromptBlock } from "../../../PromptBlock";
import { splitSkillSections } from "./helpers";
import { s } from "./styles";

export function SkillsPromptBlock({ text, color }: { text: string; color: string }) {
  const t = useTranslations("runs");
  const sections = splitSkillSections(text);
  return (
    <div style={drawer.promptRow} data-testid="skills-prompt-block">
      <div style={s.head}>
        <span style={drawer.promptDot(color)} />
        <span style={drawer.promptLabel}>{t("trace.prompt.skillsTitle")}</span>
        <Badge color="var(--text-secondary)" style={s.badge}>
          {t("trace.prompt.skillsTokens", { count: estimateTokens(text) })}
        </Badge>
      </div>
      <div style={s.list}>
        {sections.map((sec, i) => (
          <PromptBlock key={i} label={sec.title ?? t("trace.prompt.skills")} text={sec.body} color={color} />
        ))}
      </div>
    </div>
  );
}
