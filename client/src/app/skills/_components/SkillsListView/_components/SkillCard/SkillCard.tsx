/* SkillCard — one skill tile: type-tinted icon, mono name, type pill,
   description, enabled toggle, version, agent count, source and delete. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Toggle } from "@devdigest/ui";
import type { SkillListItem } from "@devdigest/shared/contracts/skills";
import { SKILL_TYPE_COLOR, SKILL_TYPE_ICON, SkillTypePill } from "../../../../../../components/skill-type-pill";
import { s } from "./styles";

export function SkillCard({
  skill,
  active,
  onOpen,
  onToggle,
  onDelete,
}: {
  skill: SkillListItem;
  active?: boolean;
  onOpen: () => void;
  onToggle: (enabled: boolean) => void;
  onDelete: () => void;
}) {
  const t = useTranslations("skills");
  const color = SKILL_TYPE_COLOR[skill.type];
  const TypeIcon = Icon[SKILL_TYPE_ICON[skill.type]];
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  // Accessible card pattern: the name is the one real button that opens the preview;
  // the toggle and delete are sibling controls (no interactive content nested inside
  // a role="button"). A click anywhere else on the card is a mouse-only shortcut.
  return (
    <div data-testid="skill-card" onClick={onOpen} style={s.card(!!active, skill.enabled)}>
      <div style={s.headerRow}>
        <div style={s.iconBox(color)} aria-hidden>
          <TypeIcon size={15} />
        </div>
        <button
          type="button"
          className="mono"
          aria-haspopup="dialog"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          style={s.nameButton}
        >
          {skill.name}
        </button>
        <label onClick={stop} onKeyDown={stop} style={s.toggle} title={t("card.toggle", { name: skill.name })}>
          <span style={s.srOnly}>{t("card.toggle", { name: skill.name })}</span>
          <Toggle on={skill.enabled} onChange={onToggle} size={14} />
        </label>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          onKeyDown={stop}
          title={t("card.delete", { name: skill.name })}
          aria-label={t("card.delete", { name: skill.name })}
          style={s.deleteBtn}
        >
          <Icon.Trash size={14} />
        </button>
      </div>
      <div style={s.pillRow}>
        <SkillTypePill type={skill.type} />
      </div>
      <div style={s.description}>{skill.description || t("card.noDescription")}</div>
      <div style={s.metaRow}>
        <span className="mono">{t("card.version", { version: skill.version })}</span>
        <span style={s.dot}>·</span>
        <span>{t("card.agents", { count: skill.agent_count })}</span>
        <span style={s.source}>{t(`listItem.source.${skill.source}`)}</span>
      </div>
    </div>
  );
}
