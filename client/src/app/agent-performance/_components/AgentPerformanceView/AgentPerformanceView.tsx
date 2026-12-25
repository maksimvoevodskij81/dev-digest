"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState } from "@devdigest/ui";
import type { AgentPerf } from "@devdigest/shared";
import { AppShell } from "../../../../components/app-shell";
import { CostBars, PeriodPicker, PerfGate, perfStyles as s, usePeriod } from "../../../../components/agent-performance";
import { formatCost } from "../../../../components/ci-runs-table";
import { NO_DATA } from "../../../../components/run-cost-badge/format";
import { formatPct } from "../../../../components/agent-performance/helpers";
import { useAgentPerformance } from "../../../../lib/hooks/agent-performance";
import { AgentPerfTable } from "./_components/AgentPerfTable";

function Tile({ label, value, hint }: { label: string; value: React.ReactNode; hint: React.ReactNode }) {
  return (
    <div style={s.tile}>
      <div style={s.tileLabel}>{label}</div>
      <div style={s.tileValue} className="tnum">{value}</div>
      <div style={s.hint}>{hint}</div>
    </div>
  );
}

function Summary({ data }: { data: AgentPerf }) {
  const t = useTranslations("agentPerformance.summary");
  const m = data.summary;
  return (
    <div style={s.row}>
      <Tile label={t("totalRuns")} value={m.runs} hint="" />
      <Tile
        label={t("totalCost")}
        value={formatCost(m.total_cost_usd, NO_DATA)}
        hint={t("pricedOf", { priced: m.priced_runs, runs: m.runs })}
      />
      <Tile
        label={t("avgAcceptRate")}
        value={m.avg_accept_rate == null ? NO_DATA : formatPct(m.avg_accept_rate)}
        hint={m.avg_accept_rate == null ? t("noDecisions") : t("acceptedOf", { accepted: m.accepted, decided: m.decided })}
      />
      <Tile
        label={t("mostActive")}
        value={m.most_active_agent ?? NO_DATA}
        hint={m.most_active_runs == null ? "" : t("runsCount", { count: m.most_active_runs })}
      />
    </div>
  );
}

export function AgentPerformanceView() {
  const t = useTranslations("agentPerformance");
  const [period, setPeriod] = usePeriod();
  const query = useAgentPerformance(period);

  return (
    <AppShell crumb={[{ label: t("title") }]}>
      <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20 }}>{t("title")}</h1>
          <p style={{ margin: 0, color: "var(--text-secondary)" }}>{t("subtitle")}</p>
        </div>
        <PeriodPicker value={period} onChange={setPeriod} />
        <PerfGate period={period} query={query}>
          {(data) =>
            data.summary.runs === 0 ? (
              <EmptyState icon="BarChart" title={t("empty.title")} body={t("empty.body")} />
            ) : (
              <>
                <Summary data={data} />
                <AgentPerfTable agents={data.agents} period={period} />
                <div style={s.row}>
                  <CostBars title={t("cost.byAgent")} segments={data.cost_by_agent} />
                  <CostBars title={t("cost.byModel")} segments={data.cost_by_model} />
                </div>
                <p style={{ margin: 0, ...s.hint }}>{t("costNote")}</p>
              </>
            )
          }
        </PerfGate>
      </div>
    </AppShell>
  );
}
