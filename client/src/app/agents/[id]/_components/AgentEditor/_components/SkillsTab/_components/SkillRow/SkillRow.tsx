/* SkillRow — one row of the agent Skills tab: drag handle · Toggle (link) ·
   mono name · type pill · "disabled" label. Only linked rows are draggable
   and keyboard-movable; the parent owns the reorder logic. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Toggle } from "@devdigest/ui";
import { SkillTypePill } from "../../../../../../../../../components/skill-type-pill";
import type { SkillRowModel } from "../../helpers";
import { s } from "./styles";

export interface SkillRowProps {
  row: SkillRowModel;
  linkedCount: number;
  dragging: boolean;
  dropTarget: boolean;
  onToggle: (on: boolean) => void;
  /** DnD + keyboard handlers; only passed for linked rows. */
  reorder?: Pick<
    React.HTMLAttributes<HTMLDivElement>,
    "onDragStart" | "onDragOver" | "onDrop" | "onDragEnd" | "onKeyDown"
  >;
  rowRef?: (el: HTMLDivElement | null) => void;
}

export function SkillRow({ row, linkedCount, dragging, dropTarget, onToggle, reorder, rowRef }: SkillRowProps) {
  const t = useTranslations("agents");
  const { skill, linked, position } = row;
  return (
    <div
      ref={rowRef}
      data-testid={`skill-row-${skill.id}`}
      data-linked={linked}
      draggable={linked}
      role={linked ? "group" : undefined}
      tabIndex={linked ? 0 : undefined}
      aria-label={
        linked ? t("skills.rowLabel", { name: skill.name, position: position ?? 0, count: linkedCount }) : undefined
      }
      style={s.row({ linked, dragging, dropTarget, disabled: !skill.enabled })}
      {...(linked ? reorder : {})}
    >
      <span style={s.handle(linked)} title={linked ? t("skills.dragHandle") : undefined} aria-hidden>
        <Icon.Menu size={14} />
      </span>
      <label style={s.toggle} title={t("skills.toggle", { name: skill.name })}>
        <span style={s.srOnly}>{t("skills.toggle", { name: skill.name })}</span>
        <Toggle on={linked} onChange={onToggle} size={14} />
      </label>
      <span className="mono" style={s.name}>
        {skill.name}
      </span>
      {!skill.enabled && (
        <span style={s.disabled} title={t("skills.disabledTitle")}>
          {t("skills.disabled")}
        </span>
      )}
      <span style={s.pill}>
        <SkillTypePill type={skill.type} />
      </span>
    </div>
  );
}
