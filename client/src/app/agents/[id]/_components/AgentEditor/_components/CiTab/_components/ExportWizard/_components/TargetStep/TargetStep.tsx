"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, SelectInput } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useAgentSkillLinks, useSkills } from "@/lib/hooks/skills";
import { TARGETS } from "../../constants";
import type { Wizard } from "../../useExportWizard";
import { s } from "../../styles";

export function TargetStep({ agent, w }: { agent: Agent; w: Wizard }) {
  const t = useTranslations("ci.exportWizard");
  const links = useAgentSkillLinks(agent.id);
  const skills = useSkills();
  const names = (links.data ?? [])
    .map((l) => skills.data?.find((x) => x.id === l.skill_id)?.name)
    .filter((n): n is string => !!n);
  const options = w.repos.map((r) => r.full_name);
  if (w.repo && !options.includes(w.repo)) options.unshift(w.repo);

  return (
    <div style={s.body}>
      <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={s.label}>{t("repoLabel")}</span>
        <SelectInput value={w.repo} onChange={w.setRepo} options={options} />
        <span style={s.hint}>{t("repoHint")}</span>
      </label>

      <div style={s.card}>
        <div>{t("agentSummary.name")}: <strong>{agent.name}</strong></div>
        <div>{t("agentSummary.model")}: <span className="mono">{agent.model}</span></div>
        <div>{t("agentSummary.skills")}: {names.length ? names.join(", ") : t("agentSummary.none")}</div>
      </div>

      {agent.provider !== "openrouter" && (
        <div role="alert" style={s.error}>{t("providerNotSupported", { provider: agent.provider })}</div>
      )}

      <div role="radiogroup" aria-label={t("steps.target")} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {TARGETS.map((x) => (
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={x.enabled}
            disabled={!x.enabled}
            style={{ ...s.card, textAlign: "left", opacity: x.enabled ? 1 : 0.55, color: "var(--text-primary)", background: "transparent" }}
          >
            <span style={s.row}>
              <strong>{t(x.labelKey)}</strong>
              {x.enabled ? <Badge>{t("recommended")}</Badge> : <span style={s.hint}>{t("targets.notAvailable")}</span>}
            </span>
            <span style={s.hint}>{t(x.descKey)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
