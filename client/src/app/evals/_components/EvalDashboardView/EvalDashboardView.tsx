/* /evals - Eval Dashboard (design 02): agents with latest metrics, recent agent runs, Run all evals, batch panel, skills. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { formatCasesPassed, formatPct } from "../../../../components/eval-metrics";
import { useActiveEvalRuns, useEvalDashboard } from "../../../../lib/hooks/eval";
import { tableCard } from "../../../../components/page-shell";
import { TONE } from "../../../../lib/tone";
import { AgentRow } from "./_components/AgentRow";
import { BatchPanel } from "./_components/BatchPanel";
import { RunAllModal } from "./_components/RunAllModal";
import { SkillsSection } from "./_components/SkillsSection";
import { STATUS_TONE, formatDate, mergeRecentRuns } from "./helpers";
import { s } from "./styles";

export function EvalDashboardView() {
  const t = useTranslations("eval");
  const { data, isLoading, isError, refetch } = useEvalDashboard();
  const { data: active } = useActiveEvalRuns();
  const [runAllOpen, setRunAllOpen] = useState(false);

  const activeAgentIds = new Set((active ?? []).filter((r) => r.owner_kind === "agent").map((r) => r.owner_id));
  const recent = data ? mergeRecentRuns(data.recent_runs, active ?? []) : [];

  return (
    <AppShell crumb={[{ label: t("page.crumbSkillsLab") }, { label: t("page.crumbEvalDashboard") }]}>
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("dashboard.defaultTitle")}</h1>
          </div>
          <Button kind="primary" size="sm" disabled={!data || data.cases_total === 0} onClick={() => setRunAllOpen(true)}>
            {t("dashboard.runAllEvals")}
          </Button>
        </div>

        {isLoading && <Skeleton height={160} />}
        {isError && <ErrorState body={t("dashboard.loading")} onRetry={() => refetch()} />}

        <BatchPanel />

        {data && data.cases_total === 0 && (
          <EmptyState icon="FlaskConical" title={t("dashboard.emptyState")} body={t("evalsTab.emptyState")} />
        )}

        {data && data.cases_total > 0 && (
          <>
            <h2 style={s.h2}>{t("dashboard.agents.title")}</h2>
            <div style={tableCard}>
            <table style={s.table}>
              <thead>
                <tr>
                  {["agent", "model", "version", "date", "casesPassed", "recallTrend"].map((k) => (
                    <th key={k} style={s.th}>{t(`dashboard.agents.${k}`)}</th>
                  ))}
                  {["recall", "precision", "citation"].map((k) => (
                    <th key={k} style={s.th}>{t(`dashboard.table.${k}`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.agents.map((a) => (
                  <AgentRow key={a.agent_id} agent={a} running={activeAgentIds.has(a.agent_id)} />
                ))}
              </tbody>
            </table>
            </div>

            <SkillsSection skills={data.skills ?? []} />

            <h2 style={s.h2}>{t("dashboard.recentRuns")}</h2>
            {recent.length === 0 ? (
              <div style={s.muted}>{t("dashboard.noRuns")}</div>
            ) : (
              <div style={tableCard}>
              <table style={s.table}>
                <thead>
                  <tr>
                    <th style={s.th}>{t("dashboard.agents.agent")}</th>
                    {["ranAt", "promptVersion"].map((k) => (
                      <th key={k} style={s.th}>{t(`runs.columns.${k}`)}</th>
                    ))}
                    {["recall", "precision", "grounding", "casesPassed", "status"].map((k) => (
                      <th key={k} style={s.th}>{t(`runs.columns.${k}`)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => (
                    <tr key={r.id}>
                      <td style={s.td}>{r.owner_name}</td>
                      <td style={s.td} className="mono">{formatDate(r.started_at)}</td>
                      <td style={s.td}>{r.prompt_version_label}</td>
                      <td style={s.td}>{formatPct(r.metrics.recall)}</td>
                      <td style={s.td}>{formatPct(r.metrics.precision)}</td>
                      <td style={s.td}>{formatPct(r.metrics.grounding_pass_rate)}</td>
                      <td style={s.td}>{formatCasesPassed(r.metrics.cases_passed, r.metrics.cases_total)}</td>
                      <td style={s.td}><Badge {...TONE[STATUS_TONE[r.status] ?? "neutral"]}>{t(`runs.status.${r.status}`)}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </>
        )}
      </div>
      {runAllOpen && <RunAllModal onClose={() => setRunAllOpen(false)} />}
    </AppShell>
  );
}
