import type { SkillType } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";

/** Skill type → accent colour (design: screen_skills.jsx). */
export const SKILL_TYPE_COLOR: Record<SkillType, string> = {
  rubric: "#3b82f6",
  convention: "#10b981",
  security: "#ef4444",
  custom: "#999999",
};

/** Skill type → icon. */
export const SKILL_TYPE_ICON: Record<SkillType, IconName> = {
  rubric: "ListChecks",
  convention: "FileText",
  security: "Shield",
  custom: "Wrench",
};

/** Every skill type in display order (type select). */
export const SKILL_TYPES: readonly SkillType[] = ["rubric", "convention", "security", "custom"];
