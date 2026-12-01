/* /skills — Skills list: search, "Add Skill" (create / import), card grid,
   side preview panel and delete confirmation. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Dropdown, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { SkillListItem } from "@devdigest/shared/contracts/skills";
import { AppShell } from "../../../../components/app-shell";
import { ConfirmDeleteModal } from "../../../../components/confirm-modal";
import { useDeleteSkill, useSkills, useUpdateSkill } from "../../../../lib/hooks/skills";
import { useToast } from "../../../../lib/toast";
import { SkillCard } from "./_components/SkillCard";
import { SkillPreviewPanel } from "./_components/SkillPreviewPanel";
import { SkillFormModal } from "./_components/SkillFormModal";
import { ImportSkillModal } from "./_components/ImportSkillModal";
import type { ListModal } from "./constants";
import { filterSkills } from "./helpers";
import { s } from "./styles";

export function SkillsListView() {
  const t = useTranslations("skills");
  const router = useRouter();
  const toast = useToast();
  const { data: skills, isLoading, isError, refetch } = useSkills();
  const update = useUpdateSkill();
  const del = useDeleteSkill();
  const [search, setSearch] = React.useState("");
  const [modal, setModal] = React.useState<ListModal>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [deleteId, setDeleteId] = React.useState<string | null>(null);

  const all = skills ?? [];
  const list = filterSkills(all, search);
  // Derived from the live list so the panel/modal never show stale data.
  const selected = all.find((sk) => sk.id === selectedId) ?? null;
  const toDelete = all.find((sk) => sk.id === deleteId) ?? null;
  const open = (id: string) => router.push(`/skills/${id}?tab=config`);

  const confirmDelete = (sk: SkillListItem) =>
    del.mutate(sk.id, {
      onSuccess: () => {
        toast.success(t("deleteConfirm.success", { name: sk.name }));
        setDeleteId(null);
        if (selectedId === sk.id) setSelectedId(null);
      },
    });

  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbSkills") }]}>
      {modal === "create" && <SkillFormModal onClose={() => setModal(null)} />}
      {modal === "import" && <ImportSkillModal onClose={() => setModal(null)} />}
      {selected && (
        <SkillPreviewPanel skill={selected} onOpen={() => open(selected.id)} onClose={() => setSelectedId(null)} />
      )}
      {toDelete && (
        <ConfirmDeleteModal
          title={t("deleteConfirm.title")}
          body={t("deleteConfirm.body", { name: toDelete.name, count: toDelete.agent_count })}
          confirmLabel={t("deleteConfirm.confirm")}
          pendingLabel={t("deleteConfirm.pending")}
          cancelLabel={t("deleteConfirm.cancel")}
          pending={del.isPending}
          onConfirm={() => confirmDelete(toDelete)}
          onCancel={() => setDeleteId(null)}
        />
      )}
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("page.heading")}</h1>
            <p style={s.subtitle}>{t("page.subtitle")}</p>
          </div>
          <div style={s.search}>
            <Icon.Search size={13} style={s.searchIcon} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("page.searchPlaceholder")}
              aria-label={t("page.searchLabel")}
              style={s.searchInput}
            />
          </div>
          <Dropdown
            width={220}
            align="right"
            trigger={
              <Button kind="primary" size="sm" icon="Plus" iconRight="ChevronDown">
                {t("page.addSkill")}
              </Button>
            }
            items={[
              { label: t("page.menu.fromScratch"), icon: "Edit", onClick: () => setModal("create") },
              { label: t("page.menu.fromFile"), icon: "Upload", onClick: () => setModal("import") },
            ]}
          />
        </div>

        {isLoading && (
          <div style={s.grid}>
            <Skeleton height={150} />
            <Skeleton height={150} />
            <Skeleton height={150} />
          </div>
        )}
        {isError && <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />}
        {!isLoading && !isError && all.length === 0 && (
          <EmptyState
            icon="Sparkles"
            title={t("page.empty.title")}
            body={t("page.empty.body")}
            cta={t("page.empty.cta")}
            onCta={() => setModal("create")}
          />
        )}
        {all.length > 0 && list.length === 0 && <div style={s.noMatch}>{t("page.noMatch", { q: search })}</div>}
        {list.length > 0 && (
          <div style={s.grid}>
            {list.map((sk) => (
              <SkillCard
                key={sk.id}
                skill={sk}
                active={sk.id === selectedId}
                onOpen={() => setSelectedId(sk.id)}
                onToggle={(enabled) => update.mutate({ id: sk.id, patch: { enabled } })}
                onDelete={() => setDeleteId(sk.id)}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
