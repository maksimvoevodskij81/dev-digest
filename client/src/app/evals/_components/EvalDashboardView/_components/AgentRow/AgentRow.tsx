/* One agent row of the dashboard table. */
"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Sparkline } from "@devdigest/ui";
import type { EvalDashboardAgentRow } from "@devdigest/shared/contracts/eval-pipeline";
import { formatCasesPassed, formatPct } from "../../../../../../components/eval-metrics";
import { formatDate, trendPoints } from "../../helpers";
import { s } from "../../styles";

export function AgentRow({
  agent,
  running,
}: {
  agent: EvalDashboardAgentRow;
  running: boolean;
}) {
  const t = useTranslations("eval");
  const router = useRouter();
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
