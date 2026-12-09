/* /evals - Eval Dashboard (design 02): agents with latest metrics, recent agent runs, Run all agents. */
"use client";

import { useCallback, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { formatCasesPassed, formatPct } from "../../../../components/eval-metrics";
import { evalErrorCode, useActiveEvalRuns, useEvalDashboard } from "../../../../lib/hooks/eval";
import { AgentRow, type StartFn } from "./_components/AgentRow";
import { formatDate, mergeRecentRuns, toSkipCode, type Skip } from "./helpers";
import { s } from "./styles";

export function EvalDashboardView() {
  const t = useTranslations("eval");
  const { data, isLoading, isError, refetch } = useEvalDashboard();
  const { data: active } = useActiveEvalRuns();
  const starters = useRef(new Map<string, StartFn>());
  const [skips, setSkips] = useState<Skip[] | null>(null);
  const [busy, setBusy] = useState(false);

  const register = useCallback((id: string, fn: StartFn | null) => {
    if (fn) starters.current.set(id, fn);
    else starters.current.delete(id);
  }, []);

  const activeAgentIds = new Set((active ?? []).filter((r) => r.owner_kind === "agent").map((r) => r.owner_id));
  const recent = data ? mergeRecentRuns(data.recent_runs, active ?? []) : [];

  async function runAll() {
    if (!data) return;
    setBusy(true);
    const found: Skip[] = [];
    for (const a of data.agents.filter((x) => x.enabled)) {
      if (a.cases_active === 0) {
        found.push({ agentId: a.agent_id, name: a.name, code: "no_active_cases", message: "" });
        continue;
      }
      const start = starters.current.get(a.agent_id);
      if (!start) continue;
      try {
        await start();
      } catch (err) {
        found.push({ agentId: a.agent_id, name: a.name, code: toSkipCode(evalErrorCode(err)) ?? "error", message: err instanceof Error ? err.message : String(err) });
      }
    }
    setSkips(found);
    setBusy(false);
  }

  return (
    <AppShell crumb={[{ label: t("page.crumbSkillsLab") }, { label: t("page.crumbEvalDashboard") }]}>
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("dashboard.defaultTitle")}</h1>
          </div>
          <Button kind="primary" size="sm" disabled={busy || !data || data.cases_total === 0} onClick={runAll}>
            {busy ? t("dashboard.running") : t("dashboard.runAllAgents")}
          </Button>
        </div>

        {isLoading && <Skeleton height={160} />}
        {isError && <ErrorState body={t("dashboard.loading")} onRetry={() => refetch()} />}

        {skips && skips.length > 0 && (
          <div role="status" style={s.skips}>
            <ul style={s.skipList}>
              {skips.map((k) => (
                <li key={k.agentId}>
                  {k.name}: {k.code === "error" ? k.message : t(`dashboard.skipped.${k.code}`)}
                </li>
              ))}
            </ul>
          </div>
        )}

        {data && data.cases_total === 0 && (
          <EmptyState icon="FlaskConical" title={t("dashboard.emptyState")} body={t("evalsTab.emptyState")} />
        )}

        {data && data.cases_total > 0 && (
          <>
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
                  <AgentRow key={a.agent_id} agent={a} running={activeAgentIds.has(a.agent_id)} register={register} />
                ))}
              </tbody>
            </table>

            <h2 style={s.h2}>{t("dashboard.recentRuns")}</h2>
            {recent.length === 0 ? (
              <div style={s.muted}>{t("dashboard.noRuns")}</div>
            ) : (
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
                      <td style={s.td}>{t(`runs.status.${r.status}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
