/* ConfigureRun — pick a PR and up to 5 agents, see the estimate, start a multi-agent review. */
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useAgents, usePulls, usePullDetail, useRunEstimate, useStartMultiReview } from "../../../../../../lib/hooks";
import { formatCost } from "../../../../../../components/run-cost-badge/format";
import { MULTI_AGENT_MAX_AGENTS as MAX_AGENTS } from "@devdigest/shared/contracts/multi-agent";
import { toggleAgent, formatEstimate } from "./helpers";

export function ConfigureRun({
  repoId,
  initialPrId,
  initialAgentIds = [],
}: {
  repoId: string;
  initialPrId?: string;
  initialAgentIds?: string[];
}) {
  const t = useTranslations("multiAgentConfigure");
  const router = useRouter();
  const [prId, setPrId] = useState(initialPrId ?? "");
  const [selected, setAgentIds] = useState<string[]>(initialAgentIds);
  const pulls = usePulls(repoId);
  const agents = useAgents();
  // Ids from the URL may be stale: an unknown id would be selected but impossible to untick.
  const agentIds = selected.filter((id) => agents.data?.some((a) => a.id === id));
  const detail = usePullDetail(prId || null);
  const estimate = useRunEstimate(agentIds);
  const start = useStartMultiReview();

  const emptyDiff = !!prId && detail.data?.files.length === 0;
  // Wait for the detail read: it is what loads the PR diff on the server.
  const canStart = !!detail.data && agentIds.length > 0 && !emptyDiff && !start.isPending;
  const est = estimate.data;
  const byAgent = new Map(est?.agents.map((a) => [a.agent_id, a]));
  const total = est && formatEstimate(est.total, formatCost);

  const onStart = () =>
    start.mutate(
      { prId, agentIds },
      {
        onSuccess: (r) => {
          if (r.multi_run_id) router.push(`/repos/${repoId}/multi-agent/${r.multi_run_id}`);
        },
      },
    );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 640 }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {t("pr")}
        <select value={prId} onChange={(e) => setPrId(e.target.value)}>
          <option value="">{t("prPlaceholder")}</option>
          {pulls.data?.map((p) => (
            <option key={p.id ?? p.number} value={p.id ?? ""} disabled={!p.id}>
              #{p.number} {p.title}
            </option>
          ))}
        </select>
      </label>

      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend>{t("agents", { max: MAX_AGENTS })}</legend>
        {agents.data?.length === 0 && <div>{t("noAgents")}</div>}
        {agents.data?.map((a) => {
            const checked = agentIds.includes(a.id);
            const row = byAgent.get(a.id);
            const e = row && formatEstimate({ duration_ms: row.mean_duration_ms, cost_usd: row.mean_cost_usd }, formatCost);
            return (
              <div key={a.id} style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <label>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && agentIds.length >= MAX_AGENTS}
                    onChange={() => setAgentIds((ids) => toggleAgent(ids, a.id))}
                  />{" "}
                  {a.name}
                  {!a.enabled && ` (${t("disabled")})`}
                </label>
                {checked && row && (
                  <span style={{ fontSize: 12 }}>
                    {row.sample_size === 0 ? (
                      t("noHistory")
                    ) : (
                      <>
                        {t("time", { value: e!.time })} · {t("cost", { value: e!.cost })} ·{" "}
                        {t("basedOn", { count: row.sample_size })}
                      </>
                    )}
                  </span>
                )}
              </div>
            );
          })}
        {agentIds.length >= MAX_AGENTS && <div style={{ fontSize: 12 }}>{t("maxReached", { max: MAX_AGENTS })}</div>}
      </fieldset>

      {est && total && (
        <div style={{ fontWeight: 500 }}>
          {t("total")}: {t("time", { value: total.time })} · {t("cost", { value: total.cost })} ·{" "}
          {t("totalAgents", { count: est.total.agents })}
          {est.total.partial && <> · {t("partial")}</>}
        </div>
      )}

      {emptyDiff && <div role="alert">{t("emptyDiff")}</div>}
      {start.isError && <div role="alert">{t("startError")}</div>}

      <div>
        <Button kind="primary" disabled={!canStart} loading={start.isPending} onClick={onStart}>
          {t("start", { count: agentIds.length })}
        </Button>
      </div>
    </div>
  );
}
