"use client";

import React, { useCallback } from "react";
import { useTranslations } from "next-intl";
import { Icon, Badge, Button, SectionLabel } from "@devdigest/ui";
import { useImportComments } from "@/lib/hooks/external-findings";
import { RunStatus } from "../RunStatus";
import { RunHistory } from "../RunHistory/RunHistory";
import { SourceGroups } from "../SourceGroups";
import { Discussion } from "../Discussion";
import { Fold } from "../Fold";
import { failedLatestRuns } from "./helpers";
import { s } from "./styles";
import type { FindingRecord, ReviewRecord, RunSummary, PrCommit } from "@devdigest/shared";
import { useIsMutating, type UseMutationResult } from "@tanstack/react-query";

interface FindingsTabProps {
  prId: string | null;
  liveRunIds: string[];
  reviewRunning: boolean;
  lethalTrifecta: FindingRecord[];
  runs: ReviewRecord[];
  prRuns: RunSummary[] | undefined;
  prCommits: PrCommit[];
  cancelMutation: UseMutationResult<any, any, string, any>;
  /** owner/repo + head sha — used to deep-link a finding's file:line to GitHub. */
  repoFullName?: string | null;
  headSha?: string | null;
  onOpenTrace: (id: string) => void;
  onDelete: (id: string) => void;
  onRunDone: () => void;
}

export function FindingsTab({
  prId,
  liveRunIds,
  reviewRunning,
  lethalTrifecta,
  runs,
  prRuns,
  prCommits,
  cancelMutation,
  repoFullName,
  headSha,
  onOpenTrace,
  onDelete,
  onRunDone,
}: FindingsTabProps) {
  const te = useTranslations("externalFindings.tab");
  const tp = useTranslations("prReview");
  const importComments = useImportComments(prId);
  const { mutate: runImport } = importComments;
  // Also true for the import that starts when the page opens (PrDetailHeader runs its own mutation).
  const importRunning = useIsMutating({ mutationKey: ["import-comments", prId] }) > 0;
  const handleImport = useCallback(() => runImport(), [runImport]);
  const handleCancelAll = useCallback(() => {
    liveRunIds.forEach((id) => cancelMutation.mutate(id));
  }, [liveRunIds, cancelMutation]);

  const handleOpenFirstTrace = useCallback(() => {
    if (liveRunIds[0]) onOpenTrace(liveRunIds[0]);
  }, [liveRunIds, onOpenTrace]);

  const handleOpenTrace = useCallback(
    (id: string) => {
      onOpenTrace(id);
    },
    [onOpenTrace],
  );

  const handleDelete = useCallback(
    (id: string) => {
      onDelete(id);
    },
    [onDelete],
  );

  // Timeline → Review-runs navigation: clicking an agent name in the timeline
  // opens + scrolls to that run's accordion above. The nonce re-triggers the
  // scroll even when the same run is clicked twice.
  const [target, setTarget] = React.useState<{ runId: string; n: number } | null>(null);
  const handleGoToReview = useCallback((runId: string) => {
    setTarget((p) => ({ runId, n: (p?.n ?? 0) + 1 }));
  }, []);

  const failedRuns = failedLatestRuns(prRuns);
  const failedCount = prRuns?.filter((r) => r.status === "failed").length ?? 0;
  const timelineSummary = tp("timeline.summary", {
    parts: [
      prRuns?.length ? tp("timeline.runs", { count: prRuns.length }) : null,
      failedCount ? tp("timeline.failed", { count: failedCount }) : null,
      prCommits.length ? tp("timeline.commits", { count: prCommits.length }) : null,
    ]
      .filter(Boolean)
      .join(", "),
  });

  return (
    <section>
      {liveRunIds.length > 0 && (
        <div style={s.liveRunSection}>
          <SectionLabel
            icon="Sparkles"
            right={
              <div style={s.cancelActions}>
                <Button
                  kind="danger"
                  size="sm"
                  icon="X"
                  loading={cancelMutation.isPending}
                  onClick={handleCancelAll}
                >
                  Cancel
                </Button>
                <Button kind="ghost" size="sm" icon="FileText" onClick={handleOpenFirstTrace}>
                  Open run trace
                </Button>
              </div>
            }
          >
            Live review
          </SectionLabel>
          <RunStatus runIds={liveRunIds} onDone={onRunDone} />
        </div>
      )}

      {reviewRunning && (
        <div style={s.reviewInProgress}>
          <Icon.RefreshCw size={16} style={{ color: "var(--accent)", animation: "ddspin 1s linear infinite" }} />
          <span style={s.reviewInProgressText}>Review in progress…</span>
          <span style={s.reviewInProgressSub}>
            the agent is analyzing the diff — this can take a while on large PRs.
          </span>
        </div>
      )}

      {lethalTrifecta.length > 0 && (
        <div style={s.lethalTrifecta}>
          <Icon.Shield size={16} style={{ color: "var(--crit)" }} />
          <span style={s.lethalTrifectaTitle}>Lethal Trifecta detected</span>
          <Badge color="var(--crit)" bg="transparent">
            {lethalTrifecta.length} finding(s)
          </Badge>
        </div>
      )}

      {failedRuns.map((r) => (
        <div key={r.run_id} role="alert" style={s.failedRun}>
          <Icon.XCircle size={16} style={{ color: "var(--crit)", flexShrink: 0 }} />
          <span style={s.failedRunTitle}>{tp("failedRun.title", { agent: r.agent_name ?? "Agent" })}</span>
          <span style={s.failedRunError} title={r.error ?? undefined}>
            {r.error}
          </span>
          <Button kind="ghost" size="sm" icon="FileText" onClick={() => handleOpenTrace(r.run_id)}>
            {tp("failedRun.openTrace")}
          </Button>
        </div>
      ))}

      {prId && <Discussion prId={prId} />}

      <SectionLabel
        icon="AlertOctagon"
        right={<span style={{ fontSize: 12, color: "var(--text-muted)" }}>{te("groupedHint")}</span>}
      >
        {te("reviewRuns")}
      </SectionLabel>
      {prId && (
        <SourceGroups
          reviews={runs}
          prId={prId}
          repoFullName={repoFullName}
          headSha={headSha}
          agentRunning={reviewRunning || liveRunIds.length > 0}
          targetRunId={target?.runId ?? null}
          targetNonce={target?.n ?? 0}
          importPending={importRunning}
          importError={importComments.isError ? importComments.error.message : null}
          onImport={handleImport}
        />
      )}

      {((prRuns && prRuns.length > 0) || prCommits.length > 0) && (
        <div style={s.timelineSection}>
          <Fold id="timeline" summary={timelineSummary}>
            <RunHistory
              runs={prRuns ?? []}
              commits={prCommits}
              onOpenTrace={handleOpenTrace}
              onGoToReview={handleGoToReview}
              onDelete={handleDelete}
            />
          </Fold>
        </div>
      )}
    </section>
  );
}
