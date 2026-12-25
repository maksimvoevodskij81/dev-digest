/* AgentEditor — agent editor with tabs Config · Skills · Context · Evals. Tab state lives in
   ?tab= (owned by the page). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ConfigTab } from "./_components/ConfigTab";
import { SkillsTab } from "./_components/SkillsTab";
import { ContextTab } from "./_components/ContextTab";
import { EvalsTab } from "./_components/EvalsTab";
import { StatsTab } from "./_components/StatsTab";
import { CiTab } from "./_components/CiTab";
import { TABS } from "./constants";
import { s } from "./styles";

export function AgentEditor({ agent, tab, onTab }: { agent: Agent; tab: string; onTab: (t: string) => void }) {
  const t = useTranslations("agents");
  const tabs = TABS.map((tb) => ({ key: tb.key, label: t(tb.labelKey), icon: tb.icon }));
  return (
    <div style={s.wrap}>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={onTab} pad="0 24px" />
      </div>
      <div style={s.body}>
        {tab === "skills" ? (
          <SkillsTab key={agent.id} agentId={agent.id} />
        ) : tab === "context" ? (
          <ContextTab key={agent.id} agentId={agent.id} />
        ) : tab === "evals" ? (
          <EvalsTab key={agent.id} agent={agent} />
        ) : tab === "stats" ? (
          <StatsTab key={agent.id} agent={agent} />
        ) : tab === "ci" ? (
          <CiTab key={agent.id} agent={agent} />
        ) : (
          // Keyed on the agent: switching agents re-mounts the form with fresh
          // state instead of copying props into state with an effect.
          <ConfigTab key={agent.id} agent={agent} />
        )}
      </div>
    </div>
  );
}
