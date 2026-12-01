/* SkillPreviewPanel — right side panel (kit Drawer) opened by a card click:
   meta + rendered body. "Open" goes to the full editor at /skills/:id. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Drawer, Markdown } from "@devdigest/ui";
import type { SkillListItem } from "@devdigest/shared/contracts/skills";
import { SkillTypePill } from "../../../../../../components/skill-type-pill";
import { estimateTokens } from "../../../../../../lib/tokens";
import { s } from "./styles";

export function SkillPreviewPanel({
  skill,
  onOpen,
  onClose,
}: {
  skill: SkillListItem;
  onOpen: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("skills");
  return (
    <Drawer
      width={560}
      title={<span className="mono">{skill.name}</span>}
      subtitle={skill.description || t("card.noDescription")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="secondary" onClick={onClose}>
            {t("panel.close")}
          </Button>
          <Button kind="primary" icon="ExternalLink" onClick={onOpen}>
            {t("panel.open")}
          </Button>
        </div>
      }
    >
      <dl style={s.meta}>
        <dt style={s.dt}>{t("panel.type")}</dt>
        <dd style={s.dd}>
          <SkillTypePill type={skill.type} />
        </dd>
        <dt style={s.dt}>{t("panel.status")}</dt>
        <dd style={s.dd}>
          {skill.enabled ? (
            <Badge color="var(--ok)" bg="var(--ok-bg)">
              {t("panel.enabled")}
            </Badge>
          ) : (
            <Badge color="var(--text-muted)">{t("panel.disabled")}</Badge>
          )}
        </dd>
        <dt style={s.dt}>{t("panel.version")}</dt>
        <dd style={s.dd} className="mono">
          {t("card.version", { version: skill.version })}
        </dd>
        <dt style={s.dt}>{t("panel.source")}</dt>
        <dd style={s.dd}>{t(`listItem.source.${skill.source}`)}</dd>
        <dt style={s.dt}>{t("panel.usedBy")}</dt>
        <dd style={s.dd}>{t("card.agents", { count: skill.agent_count })}</dd>
      </dl>
      <div style={s.bodyHead}>
        <span style={s.bodyLabel}>{t("panel.body")}</span>
        <Badge color="var(--text-muted)">{t("panel.tokens", { count: estimateTokens(skill.body) })}</Badge>
      </div>
      <div style={s.body}>
        <Markdown>{skill.body}</Markdown>
      </div>
    </Drawer>
  );
}
