/* SkillEditor — /skills/:id view: header + tabs Config · Preview · Versioning · Evals.
   The active tab lives in ?tab= so it survives reloads and can be linked. */
"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Skill } from "@devdigest/shared";
import { Badge, Button, EmptyState, ErrorState, Icon, Skeleton, Tabs } from "@devdigest/ui";
import { AppShell } from "../../../../../components/app-shell";
import { SKILL_TYPE_COLOR, SKILL_TYPE_ICON, SkillTypePill } from "../../../../../components/skill-type-pill";
import { useSkill } from "../../../../../lib/hooks/skills";
import { ApiError } from "../../../../../lib/api";
import { EvalsTab } from "./_components/EvalsTab";
import { ConfigTab } from "./_components/ConfigTab";
import { ProjectContextSection } from "./_components/ProjectContextSection";
import { PreviewTab } from "./_components/PreviewTab";
import { VersioningTab } from "./_components/VersioningTab";
import { TABS, type SkillTab } from "./constants";
import { resolveTab } from "./helpers";
import { s } from "./styles";

export function SkillEditor({ id }: { id: string }) {
  const t = useTranslations("skills");
  const router = useRouter();
  const search = useSearchParams();
  const { data: skill, isLoading, isError, error, refetch } = useSkill(id);
  const tab = resolveTab(search.get("tab"));
  const setTab = (next: string) => {
    const sp = new URLSearchParams(search.toString());
    sp.set("tab", next);
    router.replace(`/skills/${id}?${sp.toString()}`);
  };
  const tabs = TABS.map((tb) => ({ key: tb.key, label: t(`detail.tabs.${tb.key}`), icon: tb.icon }));
  const crumb = [
    { label: t("page.crumbLab") },
    { label: t("page.crumbSkills"), href: "/skills" },
    { label: skill?.name ?? t("detail.crumbSkill") },
  ];

  if (isError) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <AppShell crumb={crumb}>
        {notFound ? (
          <EmptyState icon="Sparkles" title={t("detail.notFound.title")} body={t("detail.notFound.body")} />
        ) : (
          <ErrorState fullScreen body={t("detail.loadError")} onRetry={() => refetch()} />
        )}
      </AppShell>
    );
  }

  if (isLoading || !skill) {
    return (
      <AppShell crumb={crumb}>
        <div style={s.loading}>
          <Skeleton height={24} width={240} />
          <Skeleton height={200} />
        </div>
      </AppShell>
    );
  }

  const TypeIcon = Icon[SKILL_TYPE_ICON[skill.type]];
  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.head}>
          <button type="button" style={s.back} onClick={() => router.push("/skills")}>
            {t("detail.back")}
          </button>
          <div style={s.titleRow}>
            <TypeIcon size={18} style={{ color: SKILL_TYPE_COLOR[skill.type] }} />
            <h1 className="mono" style={s.title}>
              {skill.name}
            </h1>
            <SkillTypePill type={skill.type} />
            <Badge color="var(--text-secondary)" mono>
              {t("card.version", { version: skill.version })}
            </Badge>
            {!skill.enabled && <Badge color="var(--text-muted)">{t("panel.disabled")}</Badge>}
            <span style={{ marginLeft: "auto" }}>
              <Button kind="secondary" icon="Play" onClick={() => setTab("evals")}>
                {t("detail.runOnEvals")}
              </Button>
            </span>
          </div>
        </div>
        <div style={s.tabsBar}>
          <Tabs tabs={tabs} value={tab} onChange={setTab} pad="0 24px" />
        </div>
        <div style={s.body}>
          <TabBody tab={tab} skill={skill} />
        </div>
      </div>
    </AppShell>
  );
}

function TabBody({ tab, skill }: { tab: SkillTab; skill: Skill }) {
  if (tab === "preview") return <PreviewTab body={skill.body} />;
  if (tab === "evals") return <EvalsTab skill={skill} />;
  if (tab === "versioning") return <VersioningTab skill={skill} />;
  // Re-mount the form when the skill or its version changes (save / restore)
  // instead of copying props into state with an effect.
  // The project-context section stays OUTSIDE that key: a skill save must not reset its draft.
  return (
    <>
      <ConfigTab key={`${skill.id}:${skill.version}`} skill={skill} />
      <ProjectContextSection skillId={skill.id} />
    </>
  );
}
