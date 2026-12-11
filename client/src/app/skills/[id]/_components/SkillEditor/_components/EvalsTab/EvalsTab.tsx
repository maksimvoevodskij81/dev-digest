/* EvalsTab - skill editor Evals tab (design 07): host agent picker + shared cases panel.
   The chosen host is sent on every run start; with no linked agent every start is disabled. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Skill } from "@devdigest/shared";
import { useSkillLinkedAgents } from "@/lib/hooks";
import { EvalCasesPanel } from "@/components/eval-cases-panel";
import { resolveHost } from "./helpers";
import { SkillLiftPanel } from "./_components/SkillLiftPanel";

export function EvalsTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills.evalsTab");
  const { linked, loading } = useSkillLinkedAgents(skill.id);
  const [chosen, setChosen] = useState<string | null>(null);
  const hostAgentId = resolveHost(chosen, linked.map((a) => a.id));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {loading ? (
          <span role="status">{t("loadingAgents")}</span>
        ) : linked.length === 0 ? (
          <span role="alert">{t("noHostAgent")}</span>
        ) : (
          <>
            <label htmlFor="skill-eval-host">{t("hostLabel")}</label>
            <select id="skill-eval-host" value={hostAgentId} onChange={(e) => setChosen(e.target.value)}>
              {linked.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{t("hostHelp")}</span>
          </>
        )}
      </div>
      <SkillLiftPanel skillId={skill.id} />
      <EvalCasesPanel
        owner={{ kind: "skill", id: skill.id, name: skill.name }}
        hostAgentId={hostAgentId}
        startDisabled={loading || !hostAgentId}
      />
    </div>
  );
}
