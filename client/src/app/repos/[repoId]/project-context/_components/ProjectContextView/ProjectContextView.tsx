/* /repos/:repoId/project-context — read-only list of the repo's Markdown documents
   (specs/docs/insights) and who uses them. Attach or detach per agent / skill in the panel. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { PROJECT_DOC_LIST_CAP } from "@devdigest/shared/contracts/project-context.js";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useProjectDocs } from "@/lib/hooks/project-context";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { AttachedToPanel } from "./_components/AttachedToPanel";
import { DocTable } from "./_components/DocTable";
import { s } from "./styles";

export function ProjectContextView({ repoId }: { repoId: string }) {
  const t = useTranslations("context");
  const { repos } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const docsQ = useProjectDocs(repoId);
  const [selected, setSelected] = React.useState<string | null>(null);

  const repoName = repos.find((r) => r.id === repoId)?.full_name ?? t("page.repoFallback");
  const crumb = [{ label: t("page.crumbLab") }, { label: t("title") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const list = docsQ.data;
  const selectedDoc = list?.docs.find((d) => d.path === selected) ?? null;

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <h1 style={s.title}>{t("title")}</h1>
        <div style={s.repo}>{t("picker.repoLabel", { repo: repoName })}</div>
        <div style={s.note}>{t("page.intro")}</div>

        {docsQ.isError && <ErrorState title={t("picker.loadError")} onRetry={() => void docsQ.refetch()} />}
        {!docsQ.isError && !list && (
          <div role="status" aria-label={t("page.loading")}>
            <Skeleton height={120} />
          </div>
        )}
        {list?.status === "not_cloned" && (
          <EmptyState icon="Folder" title={t("picker.notCloned.title")} body={t("picker.notCloned.body")} />
        )}
        {list?.status === "ok" && list.docs.length === 0 && (
          <EmptyState
            icon="Folder"
            title={t("picker.noMatch.title")}
            body={t("picker.noMatch.body", { roots: list.roots.join(", ") })}
          />
        )}
        {list?.status === "ok" && list.docs.length > 0 && (
          <>
            {list.truncated && <div style={s.note}>{t("picker.truncated", { cap: PROJECT_DOC_LIST_CAP })}</div>}
            <DocTable docs={list.docs} roots={list.roots} selected={selected} onSelect={setSelected} />
          </>
        )}
        {selectedDoc && (
          <AttachedToPanel
            key={selectedDoc.path}
            repoId={repoId}
            doc={selectedDoc}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </AppShell>
  );
}
