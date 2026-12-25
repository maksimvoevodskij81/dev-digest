"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Agent } from "@devdigest/shared";
import {
  CostBars,
  CostCell,
  DurationCell,
  FindingsCell,
  LastRunCell,
  PeriodPicker,
  PerfGate,
  RateCell,
  RowDetails,
  perfStyles as s,
  usePeriod,
} from "../../../../../../../components/agent-performance";
import { useAgentPerformance } from "../../../../../../../lib/hooks/agent-performance";

/** Same endpoint and formatting as the dashboard, for one agent (AC-7). Read-only: no run, no POST. */
export function StatsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agentPerformance");
  const [period, setPeriod] = usePeriod();
  const query = useAgentPerformance({ ...period, agentId: agent.id });

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
      <PeriodPicker value={period} onChange={setPeriod} />
      <PerfGate period={period} query={query}>
        {(data) => {
          const row = data.agents.find((a) => a.agent_id === agent.id);
          if (!row || row.runs === 0) return <p style={{ margin: 0 }}>{t("stats.noRuns")}</p>;
          const tile = (label: string, value: React.ReactNode) => (
            <div style={s.tile}>
              <div style={s.tileLabel}>{label}</div>
              <div>{value}</div>
            </div>
          );
          return (
            <>
              <div style={s.row}>
                {tile(t("table.runs"), <span className="tnum">{row.runs}</span>)}
                {tile(t("table.avgCost"), <CostCell row={row} />)}
                {tile(t("table.avgDuration"), <DurationCell row={row} />)}
                {tile(t("table.acceptRate"), <RateCell row={row} />)}
                {tile(t("table.findings"), <FindingsCell row={row} />)}
                {tile(t("table.lastRun"), <LastRunCell row={row} />)}
              </div>
              <RowDetails row={row} />
              <CostBars title={t("cost.byModel")} segments={data.cost_by_model} />
              <p style={{ margin: 0, ...s.hint }}>{t("costNote")}</p>
            </>
          );
        }}
      </PerfGate>
    </div>
  );
}
