/* AgentCard — model chip, skills count, enabled toggle, delete (with a
   confirmation modal). Stats are an A5 mount. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Badge, Toggle } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useDeleteAgent } from "../../../../lib/hooks/agents";
import { ConfirmDeleteModal } from "../../../../components/confirm-modal";
import { modelColor } from "./helpers";
import { s } from "./styles";

export function AgentCard({
  ag,
  active,
  skillCount,
  onClick,
  onToggle,
}: {
  ag: Agent;
  active?: boolean;
  skillCount?: number;
  onClick?: () => void;
  onToggle?: (enabled: boolean) => void;
}) {
  const t = useTranslations("agents");
  const del = useDeleteAgent();
  const [confirming, setConfirming] = React.useState(false);
  const color = modelColor(ag.model);
  return (
    <div onClick={onClick} style={s.card(!!active, ag.enabled)}>
      {confirming && (
        <ConfirmDeleteModal
          title={t("card.deleteTitle")}
          body={t("card.deleteBody", { name: ag.name })}
          confirmLabel={t("card.deleteConfirm")}
          pendingLabel={t("card.deleting")}
          cancelLabel={t("card.deleteCancel")}
          pending={del.isPending}
          onConfirm={() => del.mutate(ag.id, { onSuccess: () => setConfirming(false) })}
          onCancel={() => setConfirming(false)}
        />
      )}
      <div style={s.headerRow}>
        <div style={s.iconBox}>
          <Icon.Cpu size={15} />
        </div>
        <span style={s.name}>{ag.name}</span>
        {onToggle && (
          <label onClick={(e) => e.stopPropagation()} style={s.toggle} title={t("card.toggle", { name: ag.name })}>
            <span style={s.srOnly}>{t("card.toggle", { name: ag.name })}</span>
            <Toggle on={ag.enabled} onChange={onToggle} size={14} />
          </label>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setConfirming(true);
          }}
          disabled={del.isPending}
          title={t("card.delete", { name: ag.name })}
          aria-label={t("card.delete", { name: ag.name })}
          style={s.deleteBtn(del.isPending)}
        >
          <Icon.Trash size={14} />
        </button>
      </div>
      <div style={s.description}>{ag.description || t("card.noDescription")}</div>
      <div style={s.metaRow}>
        <span className="mono" style={s.modelChip(color)}>
          {ag.model}
        </span>
        {skillCount != null && (
          <Badge color="var(--text-secondary)" icon="Sparkles">
            {t("card.skillCount", { count: skillCount })}
          </Badge>
        )}
      </div>
    </div>
  );
}
