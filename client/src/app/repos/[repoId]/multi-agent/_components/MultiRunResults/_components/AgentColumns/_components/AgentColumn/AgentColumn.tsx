"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Icon, LiveLogStream } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import type { MultiRunRun } from "@devdigest/shared/contracts/multi-agent";
import { useRunEvents } from "@/lib/hooks/reviews";
import { useRunTrace } from "@/lib/hooks/trace";
import { RunTraceDrawer } from "@/components/run-trace-drawer";
import { eventsToLog, traceLog, formatSeconds } from "@/components/run-trace-drawer/helpers";
import { formatCost } from "@/components/run-cost-badge/format";
import { STATUS_VIEW } from "./constants";
import { s } from "./styles";

interface Props {
  run: MultiRunRun;
  findings: FindingRecord[];
  multiRunId: string;
  prNumber?: number;
}

export function AgentColumn({ run, findings, multiRunId, prNumber }: Props) {
  const t = useTranslations("multiAgentRun");
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);

  // One SSE per running column, none for finished ones (NF-3).
  const live = !run.run_deleted && !!run.run_id && (run.status === "queued" || run.status === "running");
  const { events, running: streaming } = useRunEvents(live && run.run_id ? [run.run_id] : []);
  const { data: trace } = useRunTrace(run.run_id, !live && !run.run_deleted);

  // Stream ended -> refresh the multi-run; MultiRunResults refreshes findings on the status change.
  const wasStreaming = React.useRef(false);
  React.useEffect(() => {
    if (streaming) wasStreaming.current = true;
    else if (wasStreaming.current) {
      wasStreaming.current = false;
      void qc.invalidateQueries({ queryKey: ["multi-run", multiRunId] });
    }
  }, [streaming, qc, multiRunId]);

  const name = run.agent_name ?? t("deletedAgent");
  const view = run.status ? STATUS_VIEW[run.status] : null;
  const Ico = view ? Icon[view.icon] : null;
  const log = live ? eventsToLog(events) : traceLog(trace);
  const showError = (run.status === "failed" || run.status === "cancelled") && run.error;

  return (
    <section style={s.col} aria-label={name}>
      <div style={s.name}>{name}</div>
      <div style={s.status} aria-live="polite">
        {run.run_deleted ? (
          t("runDeleted")
        ) : view && Ico && run.status ? (
          <>
            <span style={{ color: view.color, display: "inline-flex" }}>
              <Ico size={14} aria-hidden />
            </span>
            {t(`status.${run.status}`)}
          </>
        ) : null}
      </div>
      <div style={s.meta}>
        <span>{t("cost")}: {formatCost(run.cost_usd)}</span>
        {run.duration_ms != null && <span>{t("duration")}: {formatSeconds(run.duration_ms)}</span>}
      </div>
      {showError && <div style={s.error}>{run.error}</div>}
      {!run.run_deleted && run.run_id && (
        <>
          <LiveLogStream log={log} running={live && streaming} height={180} />
          <Button kind="secondary" size="sm" onClick={() => setOpen(true)}>
            {t("viewTrace")}
          </Button>
        </>
      )}
      {open && run.run_id && (
        <RunTraceDrawer
          runId={run.run_id}
          agentName={run.agent_name}
          findings={findings}
          prNumber={prNumber}
          costUsd={run.cost_usd}
          running={false}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}
