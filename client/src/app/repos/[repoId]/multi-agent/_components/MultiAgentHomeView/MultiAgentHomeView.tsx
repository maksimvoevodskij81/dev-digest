/* /repos/:repoId/multi-agent[/:multiRunId] — results of a multi-run, or Configure run.
   Opening the page never starts a run. */
"use client";

import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useLatestMultiRun } from "@/lib/hooks/multi-agent";
import { useRepoNotFound } from "@/lib/repo-context";
import { ConfigureRun } from "../ConfigureRun";
import { MultiRunResults } from "../MultiRunResults";

interface Props {
  repoId: string;
  multiRunId?: string;
  prId?: string;
  agentIds?: string[];
  forceNew?: boolean;
}

export function MultiAgentHomeView({ repoId, multiRunId, prId, agentIds, forceNew }: Props) {
  const t = useTranslations("multiAgent");
  const repoNotFound = useRepoNotFound(repoId);
  const showLatest = !multiRunId && !!prId && !forceNew;
  const latestQ = useLatestMultiRun(showLatest ? prId : null);
  const crumb = [{ label: t("crumbWorkspace") }, { label: t("title") }];

  let body;
  if (repoNotFound) body = <RepoNotFound />;
  else if (multiRunId) body = <MultiRunResults repoId={repoId} multiRunId={multiRunId} />;
  else if (showLatest && latestQ.isPending) {
    body = (
      <div role="status" aria-label={t("loading")}>
        <Skeleton height={120} />
      </div>
    );
  } else if (showLatest && latestQ.data?.multi_run) {
    body = <MultiRunResults repoId={repoId} multiRunId={latestQ.data.multi_run.id} />;
  } else {
    // key: ConfigureRun keeps its selection in state, so reset it when the query params change.
    body = (
      <ConfigureRun
        key={`${prId ?? ""}|${agentIds?.join(",") ?? ""}`}
        repoId={repoId}
        initialPrId={prId}
        initialAgentIds={agentIds}
      />
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={{ padding: "24px 32px 44px", maxWidth: 1200, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" }}>{t("title")}</h1>
        {body}
      </div>
    </AppShell>
  );
}
