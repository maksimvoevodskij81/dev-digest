"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, SeverityBadge, Sparkline } from "@devdigest/ui";
import type { AgentPerfRow } from "@devdigest/shared";
import { formatCost, formatDuration } from "../ci-runs-table";
import { NO_DATA } from "../run-cost-badge/format";
import { formatPct, isSmallSample, pendingOf, rateColor } from "./helpers";
import { s } from "./styles";

/** Avg cost plus how many runs had a known cost (AC-8). */
export function CostCell({ row }: { row: AgentPerfRow }) {
  const t = useTranslations("agentPerformance.cell");
  return (
    <>
      <div>{formatCost(row.avg_cost_usd, NO_DATA)}</div>
      <div style={s.hint}>{t("pricedOf", { priced: row.priced_runs, runs: row.runs })}</div>
    </>
  );
}

export function DurationCell({ row }: { row: AgentPerfRow }) {
  return <>{formatDuration(row.avg_latency_ms == null ? null : row.avg_latency_ms / 1000)}</>;
}

/** Accept rate with its denominator; fewer than 5 decided findings is marked (AC-8, AC-9). */
export function RateCell({ row }: { row: AgentPerfRow }) {
  const t = useTranslations("agentPerformance.cell");
  if (row.accept_rate == null) {
    return (
      <>
        <div>{NO_DATA}</div>
        <div style={s.hint}>{t("noDecisions")}</div>
      </>
    );
  }
  return (
    <>
      <div>
        <span style={isSmallSample(row) ? undefined : { color: rateColor(row.accept_rate) }}>{formatPct(row.accept_rate)}</span>{" "}
        {isSmallSample(row) && <Badge>{t("smallSample")}</Badge>}
      </div>
      <div style={s.hint}>{t("decidedOf", { accepted: row.accepted, decided: row.decided })}</div>
    </>
  );
}

/** Findings of the period; the sparkline shows findings per run for the last done runs. */
export function FindingsCell({ row }: { row: AgentPerfRow }) {
  const t = useTranslations("agentPerformance.cell");
  return (
    <>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span className="tnum">{row.findings_total}</span>
        {row.trend.length > 1 && (
          <span role="img" aria-label={t("trend", { values: row.trend.join(", ") })} title={t("trend", { values: row.trend.join(", ") })}>
            <Sparkline data={row.trend} w={56} h={16} />
          </span>
        )}
      </div>
      {row.avg_findings_per_run != null && <div style={s.hint}>{t("perRun", { avg: row.avg_findings_per_run.toFixed(1) })}</div>}
    </>
  );
}

export function LastRunCell({ row }: { row: AgentPerfRow }) {
  return <>{row.last_run_at ? new Date(row.last_run_at).toLocaleString() : NO_DATA}</>;
}

/** The expanded part of a row, also shown on the Stats tab. */
export function RowDetails({ row }: { row: AgentPerfRow }) {
  const t = useTranslations("agentPerformance.details");
  const sev = row.findings_by_severity;
  const item = (label: string, value: React.ReactNode) => (
    <div style={{ display: "flex", gap: 6 }}>
      <dt style={s.hint}>{label}</dt>
      <dd style={{ margin: 0 }}>{value}</dd>
    </div>
  );
  return (
    <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <dt style={s.hint}>{t("bySeverity")}</dt>
        <dd style={{ margin: 0, display: "flex", gap: 6 }}>
          <SeverityBadge severity="CRITICAL" count={sev.CRITICAL} />
          <SeverityBadge severity="WARNING" count={sev.WARNING} />
          <SeverityBadge severity="SUGGESTION" count={sev.SUGGESTION} />
        </dd>
      </div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        {item(t("accepted"), row.accepted)}
        {item(t("dismissed"), row.dismissed)}
        {item(t("pending"), pendingOf(row))}
        {item(t("unsuccessful"), row.unsuccessful_runs)}
        {item(t("totalCost"), formatCost(row.total_cost_usd, NO_DATA))}
      </div>
    </dl>
  );
}
