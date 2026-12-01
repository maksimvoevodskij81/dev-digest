/* SkillTypePill — coloured pill with the translated skill type. Shared by the
   Skills pages and the agent Skills tab. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import { SKILL_TYPE_COLOR } from "./constants";

export function SkillTypePill({ type }: { type: SkillType }) {
  const t = useTranslations("skills");
  const color = SKILL_TYPE_COLOR[type];
  return (
    <Badge color={color} bg={color + "1f"}>
      {t(`listItem.type.${type}`)}
    </Badge>
  );
}
