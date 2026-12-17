/* MultiRunResults — header, view-mode switch, disagreement block and the agents' results. */
"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMultiRun, useMultiRunFindings } from "@/lib/hooks/multi-agent";
import { usePullDetail } from "@/lib/hooks";
import { ApiError } from "@/lib/api";
import { AgentColumns } from "./_components/AgentColumns";
import { AgentTabs } from "./_components/AgentTabs";
import { DisagreeBlock } from "./_components/DisagreeBlock";
import { readMode, startNewHref, terminalSignature, writeMode, type ViewMode } from "./helpers";

const MODES: ViewMode[] = ["columns", "tabs"];

export function MultiRunResults({ repoId, multiRunId }: { repoId: string; multiRunId: string }) {
  const t = useTranslations("multiAgent");
  const qc = useQueryClient();
  const runQ = useMultiRun(multiRunId);
  const multiRun = runQ.data;
  const findingsQ = useMultiRunFindings(multiRunId, multiRun?.pr_id);
  const pr = usePullDetail(multiRun?.pr_id).data;
  // Start from the server-safe default, read storage after mount: no hydration mismatch.
  const [mode, setMode] = useState<ViewMode>("columns");
  useEffect(() => setMode(readMode()), []);

  // A run turning terminal refreshes findings even if SSE dropped early.
  const sig = multiRun ? terminalSignature(multiRun.runs) : null;
  const prevSig = useRef(sig);
  useEffect(() => {
    if (sig !== prevSig.current && multiRun) void qc.invalidateQueries({ queryKey: ["reviews", multiRun.pr_id] });
    prevSig.current = sig;
  }, [sig, multiRun, qc]);

  if (runQ.error instanceof ApiError && runQ.error.status === 404) {
    return <EmptyState icon="Users" title={t("notFound.title")} body={t("notFound.body")} />;
  }
  if (runQ.isError) return <ErrorState title={t("loadError")} onRetry={() => void runQ.refetch()} />;
  if (!multiRun) {
    return (
      <div role="status" aria-label={t("loading")}>
        <Skeleton height={160} />
      </div>
    );
  }

  const pick = (m: ViewMode) => {
    setMode(m);
    writeMode(m);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <strong>{pr ? t("results.pr", { number: pr.number, title: pr.title }) : t("results.prFallback")}</strong>
        <span style={{ color: "var(--text-secondary)", fontSize: 12.5 }}>
          {t("results.startedAt", { time: new Date(multiRun.ran_at).toLocaleString() })} ·{" "}
          {t(`results.status.${multiRun.status}`)}
        </span>
        <Link href={startNewHref(repoId, multiRun)} style={{ marginLeft: "auto", color: "var(--accent, inherit)" }}>
          {t("results.startNew")}
        </Link>
      </div>
      <div role="group" aria-label={t("results.modeLabel")} style={{ display: "flex", gap: 6 }}>
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => pick(m)}
            style={{
              padding: "4px 10px",
              border: "1px solid var(--border)",
              borderRadius: 6,
              cursor: "pointer",
              color: "inherit",
              background: mode === m ? "var(--bg-elevated)" : "transparent",
              fontWeight: mode === m ? 600 : 400,
            }}
          >
            {t(`results.${m}`)}
          </button>
        ))}
      </div>
      {findingsQ.isError && <ErrorState title={t("results.findingsError")} onRetry={() => void findingsQ.refetch()} />}
      {findingsQ.data && <DisagreeBlock groups={findingsQ.data.groups} runs={multiRun.runs} />}
      {mode === "columns" ? (
        <AgentColumns multiRun={multiRun} findings={findingsQ.data?.findings ?? []} prNumber={pr?.number} />
      ) : (
        <AgentTabs multiRun={multiRun} findings={findingsQ.data?.findings} />
      )}
    </div>
  );
}
