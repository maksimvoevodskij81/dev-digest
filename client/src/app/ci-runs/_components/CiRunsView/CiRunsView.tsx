"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton, SelectInput } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { CiRunsTable } from "../../../../components/ci-runs-table";
import { useAgents } from "../../../../lib/hooks/agents";
import { useRepos } from "../../../../lib/hooks/core";
import { useCiRuns, useRefreshCiRuns } from "../../../../lib/hooks/ci";
import { CiRunDrawer } from "./_components/CiRunDrawer";

const srOnly = { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" } as const;

export function CiRunsView() {
  const t = useTranslations("ci.runs");
  const [repo, setRepo] = React.useState("");
  const [agentId, setAgentId] = React.useState("");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const filtered = repo !== "" || agentId !== "";

  const { data: repos } = useRepos();
  const { data: agents } = useAgents();
  const runs = useCiRuns({ repo: repo || undefined, agent_id: agentId || undefined });
  const refresh = useRefreshCiRuns();

  const items = runs.data?.items ?? [];
  const open = items.find((r) => r.id === openId);
  const repoId = open ? (repos?.find((r) => r.full_name === open.repo)?.id ?? null) : null;
  const firstAgent = agents?.[0]?.id;
  const emptyHref = firstAgent ? `/agents/${firstAgent}?tab=ci&wizard=1` : "/agents";

  return (
    <AppShell crumb={[{ label: t("title") }]}>
      <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
          <div style={{ flex: 1 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>{t("title")}</h1>
            <p style={{ margin: 0, color: "var(--text-secondary)" }}>{t("subtitle")}</p>
          </div>
          <label>
            <span style={srOnly}>{t("filters.repo")}</span>
            <SelectInput
              mono={false}
              value={repo}
              onChange={setRepo}
              options={[{ value: "", label: t("filters.allRepos") }, ...(repos ?? []).map((r) => ({ value: r.full_name, label: r.full_name }))]}
            />
          </label>
          <label>
            <span style={srOnly}>{t("filters.agent")}</span>
            <SelectInput
              mono={false}
              value={agentId}
              onChange={setAgentId}
              options={[{ value: "", label: t("filters.allAgents") }, ...(agents ?? []).map((a) => ({ value: a.id, label: a.name }))]}
            />
          </label>
          <Button kind="secondary" size="sm" icon="RefreshCw" loading={refresh.isPending} onClick={() => refresh.mutate()}>
            {refresh.isPending ? t("refreshing") : t("refresh")}
          </Button>
        </div>

        {refresh.isError && <div role="alert">{t("refreshError")} {refresh.error.message}</div>}
        {refresh.data && (
          <div role="status">
            {t("refreshResult", {
              ingested: refresh.data.ingested,
              duplicates: refresh.data.duplicates,
              rejected: refresh.data.rejected.length,
            })}
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
              {refresh.data.rejected.map((r) => (
                <li key={r.run_id}>{t("rejectedItem", { runId: r.run_id, reason: r.reason })}</li>
              ))}
            </ul>
          </div>
        )}

        {runs.isError && <ErrorState title={t("error")} onRetry={() => runs.refetch()} />}
        {runs.isLoading && (
          <div aria-label={t("loading")} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <Skeleton height={40} />
            <Skeleton height={40} />
            <Skeleton height={40} />
          </div>
        )}
        {!runs.isLoading && !runs.isError && items.length === 0 && !filtered && (
          <>
            <EmptyState icon="Workflow" title={t("emptyTitle")} body={t("emptyBody")} />
            <Link href={emptyHref} style={{ alignSelf: "center" }}>{t("emptyLink")}</Link>
          </>
        )}
        {!runs.isLoading && !runs.isError && items.length === 0 && filtered && <p style={{ margin: 0 }}>{t("emptyFiltered")}</p>}
        {items.length > 0 && <CiRunsTable runs={items} onOpen={setOpenId} />}
        {runs.hasNextPage && (
          <Button kind="secondary" size="sm" loading={runs.isFetchingNextPage} onClick={() => runs.fetchNextPage()}>
            {t("loadMore")}
          </Button>
        )}
      </div>
      {open && <CiRunDrawer run={open} repoId={repoId} onClose={() => setOpenId(null)} />}
    </AppShell>
  );
}
