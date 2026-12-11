/* Agent eval dashboard (design 03): picker, range, Run eval, alert, cards, trend chart,
   run history with Compare (2 selected), run detail drawer. */
"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { EvalMetricCards, RegressionAlert } from "@/components/eval-metrics";
import { EvalRunHistory } from "@/components/eval-run-history";
import { EvalRunDetail } from "@/components/eval-run-detail";
import { EvalCompareModal } from "@/components/eval-compare";
import { EvalCallout } from "@/components/eval-callout";
import { EvalRunDialog } from "@/components/eval-run-dialog";
import { useAgents, useEvalOverview, type EvalOverviewDays } from "@/lib/hooks";
import { MetricTrendChart } from "../MetricTrendChart";
import { s } from "./styles";

export const DEFAULT_DAYS: EvalOverviewDays = 30;
const RANGES: { value: EvalOverviewDays; key: string }[] = [
  { value: 7, key: "d7" },
  { value: 30, key: "d30" },
  { value: 90, key: "d90" },
  { value: "all", key: "all" },
];

export function AgentEvalDashboardView({ agentId }: { agentId: string }) {
  const t = useTranslations("eval");
  const router = useRouter();
  const [days, setDays] = useState<EvalOverviewDays>(DEFAULT_DAYS);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [compare, setCompare] = useState<[string, string] | null>(null);
  const [runDialog, setRunDialog] = useState(false);
  const agents = useAgents();
  const overview = useEvalOverview("agent", agentId, days);
  const o = overview.data;
  const agent = agents.data?.find((a) => a.id === agentId);
  const name = o?.owner_name ?? agent?.name ?? t("dashboard.defaultTitle");
  const running = !!o?.active_run;

  return (
    <AppShell
      crumb={[
        { label: t("page.crumbSkillsLab") },
        { label: t("page.crumbEvalDashboard"), href: "/evals" },
        { label: name },
      ]}
    >
      <div style={s.page}>
        <Link href="/evals" style={s.back}>
          ‹ {t("page.crumbAgents")}
        </Link>
        <div style={s.top}>
          <div>
            <h1 style={s.title}>{name}</h1>
            {o && <div style={s.sub}>{t("dashboard.casesSummary", { count: o.cases_active, runs: o.history.length })}</div>}
          </div>
          <div style={s.controls}>
            <select
              style={s.select}
              aria-label={t("page.crumbAgents")}
              value={agentId}
              onChange={(e) => router.push(`/evals/agents/${e.target.value}`)}
            >
              {(agents.data ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select
              style={s.select}
              aria-label={t("dashboard.recentRuns")}
              value={String(days)}
              onChange={(e) => setDays(e.target.value === "all" ? "all" : (Number(e.target.value) as EvalOverviewDays))}
            >
              {RANGES.map((r) => (
                <option key={r.key} value={String(r.value)}>
                  {t(`trend.range.${r.key}`)}
                </option>
              ))}
            </select>
            <Button kind="primary" disabled={running || !o || o.cases_active === 0} onClick={() => setRunDialog(true)}>
              {running ? t("dashboard.running") : t("dashboard.runEval", { count: o?.cases_active ?? 0 })}
            </Button>
          </div>
        </div>
        {overview.isLoading && <div aria-live="polite">{t("dashboard.loading")}</div>}
        {o && (
          <>
            <RegressionAlert alerts={o.alerts} />
            <EvalCallout callout={o.callout} onOpenCompare={(b, h) => setCompare([b, h])} />
            <EvalMetricCards run={o.latest_full} deltas={o.deltas} />
            <MetricTrendChart points={o.trend} />
            <div>
              <h2 style={s.heading}>{t("dashboard.recentRuns")}</h2>
              <EvalRunHistory runs={o.history} onOpen={setOpenRun} onCompare={(b, h) => setCompare([b, h])} />
            </div>
          </>
        )}
      </div>
      {runDialog && (
        <EvalRunDialog
          owner={{ kind: "agent", id: agentId }}
          onStarted={() => setRunDialog(false)}
          onClose={() => setRunDialog(false)}
        />
      )}
      {openRun && <EvalRunDetail runId={openRun} onClose={() => setOpenRun(null)} />}
      {compare && <EvalCompareModal baseRunId={compare[0]} headRunId={compare[1]} onClose={() => setCompare(null)} />}
    </AppShell>
  );
}
