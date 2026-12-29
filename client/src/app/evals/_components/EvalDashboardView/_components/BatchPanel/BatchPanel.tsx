/* Current Run all batch: the active one, else the latest finished or interrupted one (also after reload).
   Mounted always so a batch started in another tab shows up with the poll. */
"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import { useCurrentEvalBatch } from "../../../../../../lib/hooks/eval";
import { formatCasesPassed, formatPct, RunCostText } from "../../../../../../components/eval-metrics";
import { tableCard } from "../../../../../../components/page-shell";
import { TONE } from "../../../../../../lib/tone";
import { STATUS_TONE, runStatuses, statusChanges } from "../../helpers";
import { s as ds, srOnly } from "../../styles";

export function BatchPanel() {
  const t = useTranslations("eval");
  const { data: batch } = useCurrentEvalBatch();
  const [announcement, setAnnouncement] = useState("");
  const seen = useRef<{ id: string; statuses: Record<string, string> } | null>(null);

  // Announce only runs whose status changed since the previous poll of the same batch.
  useEffect(() => {
    if (!batch) return;
    const prev = seen.current && seen.current.id === batch.batch_id ? seen.current.statuses : null;
    const changes = statusChanges(prev, batch);
    seen.current = { id: batch.batch_id, statuses: runStatuses(batch) };
    if (changes.length > 0) {
      setAnnouncement(changes.map((c) => t("batch.announce", { owner: c.owner, status: t(`runs.status.${c.status}`) })).join(". "));
    }
  }, [batch, t]);

  if (!batch) return null;
  const runs = new Map(batch.runs.map((r) => [r.id, r]));
  const reasonText = (reason: string | null) => (reason ? t(`runDialog.blocking.${reason}`) : "");

  return (
    <section aria-labelledby="batch-panel-title">
      <h2 id="batch-panel-title" style={ds.h2}>
        {batch.active ? t("batch.title") : t("batch.latestTitle")} · {t(`batch.state.${batch.status}`)}
      </h2>
      <div role="status" aria-live="polite" style={srOnly}>{announcement}</div>
      {batch.status === "interrupted" && <div style={ds.skips}>{t("batch.interrupted")}</div>}
      <div style={tableCard}>
      <table style={ds.table}>
        <thead>
          <tr>
            {["owner", "outcome", "status", "metrics", "cost"].map((k) => (
              <th key={k} style={ds.th}>{t(`batch.${k}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {batch.items.map((it) => {
            const run = it.run_id ? runs.get(it.run_id) : undefined;
            return (
              <tr key={`${it.owner_kind}:${it.owner_id}`}>
                <td style={ds.td}>{it.owner_name}</td>
                <td style={ds.td}>
                  {t(`runAll.result.${it.outcome}`)}
                  {it.outcome !== "queued" && (it.message || it.reason) ? `: ${it.message ?? reasonText(it.reason)}` : ""}
                </td>
                <td style={ds.td}>{run ? <Badge {...TONE[STATUS_TONE[run.status] ?? "neutral"]}>{t(`runs.status.${run.status}`)}</Badge> : "-"}</td>
                <td style={ds.td}>
                  {run
                    ? `${formatPct(run.metrics.recall)} · ${formatCasesPassed(run.metrics.cases_passed, run.metrics.cases_total)}`
                    : "-"}
                </td>
                <td style={ds.td}><RunCostText run={run} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </section>
  );
}
