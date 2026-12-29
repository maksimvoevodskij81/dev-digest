"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { AgentPerfRow } from "@devdigest/shared";
import {
  CostCell,
  DurationCell,
  FindingsCell,
  LastRunCell,
  RateCell,
  RowDetails,
  periodToParams,
  sortRows,
  type Period,
  type SortDir,
  type SortKey,
} from "../../../../../../components/agent-performance";

import { tableCard } from "../../../../../../components/page-shell";

const cell = { padding: "10px 12px", textAlign: "left", verticalAlign: "top", borderBottom: "1px solid var(--border)" } as const;

export function AgentPerfTable({ agents, period }: { agents: AgentPerfRow[]; period: Period }) {
  const t = useTranslations("agentPerformance.table");
  const [sort, setSort] = React.useState<{ key: SortKey; dir: SortDir }>({ key: "runs", dir: "desc" });
  const [open, setOpen] = React.useState<string | null>(null);
  const rows = sortRows(agents, sort.key, sort.dir);
  const toggleSort = (key: SortKey) =>
    setSort((cur) => ({ key, dir: cur.key === key && cur.dir === "desc" ? "asc" : "desc" }));

  const head = (key: SortKey, label: string) => (
    <th
      scope="col"
      style={cell}
      aria-sort={sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button type="button" onClick={() => toggleSort(key)} style={{ background: "none", color: "inherit", textAlign: "inherit", padding: 0, border: 0, cursor: "pointer", font: "inherit" }}>
        {label}
        {sort.key === key ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );

  return (
    <div style={tableCard}>
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
      <thead>
        <tr>
          <th scope="col" style={cell}>{t("agent")}</th>
          {head("runs", t("runs"))}
          {head("avg_cost_usd", t("avgCost"))}
          <th scope="col" style={cell}>{t("avgDuration")}</th>
          {head("accept_rate", t("acceptRate"))}
          <th scope="col" style={cell}>{t("findings")}</th>
          {head("last_run_at", t("lastRun"))}
          <th scope="col" style={cell}>{t("actions")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const expanded = open === r.agent_id;
          const view = (
            <Link style={{ color: "var(--accent-text)", textDecoration: "underline" }} href={`/agents/${r.agent_id}?${new URLSearchParams({ tab: "stats", ...Object.fromEntries(periodToParams(period)) })}`} aria-label={t("viewAgent", { name: r.agent_name })}>
              {t("view")}
            </Link>
          );
          return (
            <React.Fragment key={r.agent_id}>
              <tr>
                <td style={cell}>
                  {r.runs === 0 ? (
                    r.agent_name
                  ) : (
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-label={t(expanded ? "collapse" : "expand", { name: r.agent_name })}
                      onClick={() => setOpen(expanded ? null : r.agent_id)}
                      style={{ background: "none", color: "inherit", textAlign: "inherit", padding: 0, border: 0, cursor: "pointer", font: "inherit", fontWeight: 600 }}
                    >
                      {expanded ? "▾" : "▸"} {r.agent_name}
                    </button>
                  )}
                  <div className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>{r.provider}/{r.model}</div>
                </td>
                {r.runs === 0 ? (
                  <td colSpan={6} style={{ ...cell, color: "var(--text-secondary)" }}>{t("noRuns")}</td>
                ) : (
                  <>
                    <td style={cell} className="tnum">{r.runs}</td>
                    <td style={cell}><CostCell row={r} /></td>
                    <td style={cell}><DurationCell row={r} /></td>
                    <td style={cell}><RateCell row={r} /></td>
                    <td style={cell}><FindingsCell row={r} /></td>
                    <td style={cell}><LastRunCell row={r} /></td>
                  </>
                )}
                <td style={cell}>{view}</td>
              </tr>
              {expanded && (
                <tr>
                  <td colSpan={8} style={{ ...cell, background: "var(--bg-surface)" }}><RowDetails row={r} /></td>
                </tr>
              )}
            </React.Fragment>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}
