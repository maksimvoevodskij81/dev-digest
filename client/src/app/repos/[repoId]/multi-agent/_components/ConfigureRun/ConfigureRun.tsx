/* ConfigureRun — pick a PR and up to 5 agents, see the estimate, start a multi-agent review. */
"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Card, SelectInput } from "@devdigest/ui";
import { useAgents, usePulls, usePullDetail, useLatestMultiRun, useRunEstimate, useStartMultiReview } from "../../../../../../lib/hooks";
import { formatCost } from "../../../../../../components/run-cost-badge/format";
import { MULTI_AGENT_MAX_AGENTS as MAX_AGENTS } from "@devdigest/shared/contracts/multi-agent";
import { toggleAgent } from "@/lib/agent-selection";
import { formatEstimate } from "./helpers";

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
  const latest = useLatestMultiRun(prId || null).data?.multi_run;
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
    <Card style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 720, fontSize: 14 }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {t("pr")}
        <SelectInput
          mono={false}
          value={prId}
          onChange={setPrId}
          options={[
            { value: "", label: t("prPlaceholder") },
            ...(pulls.data ?? []).flatMap((p) => (p.id ? [{ value: p.id, label: `#${p.number} ${p.title}` }] : [])),
          ]}
        />
      </label>

      {latest && (
        <Link href={`/repos/${repoId}/multi-agent/${latest.id}`} style={{ color: "var(--accent)" }}>
          {t("latest", { time: new Date(latest.ran_at).toLocaleString() })}
        </Link>
      )}

      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={{ padding: 0, marginBottom: 4 }}>{t("agents", { max: MAX_AGENTS })}</legend>
        {agents.data?.length === 0 && <div>{t("noAgents")}</div>}
        {agents.data?.map((a) => {
            const checked = agentIds.includes(a.id);
            const row = byAgent.get(a.id);
            const e = row && formatEstimate({ duration_ms: row.mean_duration_ms, cost_usd: row.mean_cost_usd }, formatCost);
            return (
              <div
                key={a.id}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  padding: "8px 0",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <label style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && agentIds.length >= MAX_AGENTS}
                    onChange={() => setAgentIds(toggleAgent(agentIds, a.id))}
                  />
                  <span>
                    {a.name}{" "}
                    <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
                      {a.enabled ? a.model : `${a.model} · ${t("disabled")}`}
                    </span>
                  </span>
                </label>
                {checked && row && (
                  <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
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

      {emptyDiff && <div role="alert" style={{ color: "var(--warn)" }}>{t("emptyDiff")}</div>}
      {start.isError && <div role="alert" style={{ color: "var(--crit)" }}>{t("startError")}</div>}

      <div>
        <Button kind="primary" disabled={!canStart} loading={start.isPending} onClick={onStart}>
          {t("start", { count: agentIds.length })}
        </Button>
      </div>
    </Card>
  );
}
