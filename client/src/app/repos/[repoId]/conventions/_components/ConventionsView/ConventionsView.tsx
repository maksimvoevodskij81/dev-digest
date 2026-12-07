/* /repos/:repoId/conventions — Conventions Extractor: scan the repo, review the
   evidence-backed candidates (accept / reject / edit) and turn the accepted ones
   into a `repo-conventions` skill (or one per category). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useConventions, useExtractConventions, usePatchConvention } from "@/lib/hooks/conventions";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { ConventionCard } from "./_components/ConventionCard";
import { ConventionsHeader } from "./_components/ConventionsHeader";
import { CreateConventionSkillModal } from "./_components/CreateConventionSkillModal";
import { SKELETON_CARDS } from "./constants";
import { countAccepted } from "./helpers";
import { s } from "./styles";

export function ConventionsView({ repoId }: { repoId: string }) {
  const t = useTranslations("conventions");
  const { repos } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const { data, isLoading, isError, error, refetch } = useConventions(repoId);
  const extract = useExtractConventions(repoId);
  const patch = usePatchConvention(repoId);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [created, setCreated] = React.useState<Skill[] | null>(null);

  const repo = repos.find((r) => r.id === repoId) ?? null;
  const repoName = repo?.full_name ?? t("page.repoFallback");
  const items = data?.items ?? [];
  const accepted = countAccepted(items);
  const scanning = extract.isPending;
  const runScan = () => {
    setCreated(null);
    extract.mutate();
  };
  const crumb = [{ label: t("page.crumbLab") }, { label: t("page.crumbConventions") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      {modalOpen && (
        <CreateConventionSkillModal
          repoId={repoId}
          repoName={repoName}
          acceptedCount={accepted}
          onClose={() => setModalOpen(false)}
          onCreated={setCreated}
        />
      )}
      <div style={s.page}>
        <ConventionsHeader
          repoName={repoName}
          scan={data?.scan}
          accepted={accepted}
          total={items.length}
          scanning={scanning}
          onScan={runScan}
          onCreate={() => setModalOpen(true)}
        />

        {created && created.length > 0 && (
          <div role="status" style={s.created}>
            <Icon.CheckCircle size={16} color="var(--ok)" />
            <span style={s.createdText}>
              {t("page.created", { count: created.length, names: created.map((sk) => sk.name).join(", ") })}
            </span>
            <Link href="/skills" style={s.link}>
              {t("page.openSkills")}
            </Link>
            <button type="button" onClick={() => setCreated(null)} aria-label={t("page.dismiss")} style={s.dismiss}>
              <Icon.X size={14} />
            </button>
          </div>
        )}

        {scanning && (
          <div role="status" style={s.scanning}>
            <Icon.RefreshCw size={16} style={s.spin} />
            <span>
              <span style={s.scanningTitle}>{t("page.scanning")}</span> {t("page.scanningBody")}
            </span>
          </div>
        )}

        {extract.isError && !scanning && (
          <ErrorState title={t("page.extractionFailed")} body={extract.error.message} onRetry={runScan} />
        )}

        {isLoading && (
          <div style={s.list}>
            {Array.from({ length: SKELETON_CARDS }, (_, i) => (
              <Skeleton key={i} height={170} />
            ))}
          </div>
        )}

        {isError && <ErrorState title={t("page.loadError")} body={error.message} onRetry={() => refetch()} />}

        {data && items.length === 0 && !scanning && !extract.isError && (
          <EmptyState
            icon="ListChecks"
            title={t("page.empty.title")}
            body={data.scan ? t("page.empty.afterScanBody") : t("page.empty.body")}
            cta={t("page.empty.cta")}
            onCta={runScan}
          />
        )}

        {items.length > 0 && (
          <div style={s.list}>
            {items.map((c) => (
              <ConventionCard
                key={c.id}
                convention={c}
                repoFullName={repo?.full_name}
                branch={repo?.default_branch}
                onPatch={(p) => patch.mutate({ id: c.id, patch: p })}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
