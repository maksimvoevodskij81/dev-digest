/* One agent row of the dashboard table. Owns useStartEvalRun for its agent and
   hands the start function to the parent so "Run all agents" can reuse it. */
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Sparkline } from "@devdigest/ui";
import type { EvalDashboardAgentRow } from "@devdigest/shared/contracts/eval-pipeline";
import { useStartEvalRun } from "../../../../../../lib/hooks/eval";
import { formatCasesPassed, formatPct } from "../../../../../../components/eval-metrics";
import { formatDate, trendPoints } from "../../helpers";
import { s } from "../../styles";

export type StartFn = () => Promise<unknown>;

export function AgentRow({
  agent,
  running,
  register,
}: {
  agent: EvalDashboardAgentRow;
  running: boolean;
  register: (agentId: string, start: StartFn | null) => void;
}) {
  const t = useTranslations("eval");
  const router = useRouter();
  const start = useStartEvalRun("agent", agent.agent_id);
  const { mutateAsync } = start;

  useEffect(() => {
    register(agent.agent_id, () => mutateAsync({}));
    return () => register(agent.agent_id, null);
  }, [agent.agent_id, mutateAsync, register]);

  const last = agent.last_full;
  const pts = trendPoints(agent.recall_trend);
  const open = () => router.push(`/evals/agents/${agent.agent_id}`);

  return (
    <tr>
      <td style={s.td}>
        <button type="button" style={s.link} onClick={open}>
          {agent.name}
        </button>
        {running && <span style={s.muted}> · {t("runs.status.running")}</span>}
      </td>
      <td style={s.td}>{agent.model}</td>
      {last ? (
        <>
          <td style={s.td}>{last.prompt_version_label}</td>
          <td style={s.td} className="mono">{formatDate(last.started_at)}</td>
          <td style={s.td}>{formatCasesPassed(last.metrics.cases_passed, last.metrics.cases_total)}</td>
          <td style={s.td}>{pts ? <Sparkline data={pts} w={60} h={20} /> : "-"}</td>
          <td style={s.td}>{formatPct(last.metrics.recall)}</td>
          <td style={s.td}>{formatPct(last.metrics.precision)}</td>
          <td style={s.td}>{formatPct(last.metrics.grounding_pass_rate)}</td>
        </>
      ) : (
        <td style={{ ...s.td, ...s.muted }} colSpan={7}>
          {t("dashboard.neverRun")}
        </td>
      )}
    </tr>
  );
}
