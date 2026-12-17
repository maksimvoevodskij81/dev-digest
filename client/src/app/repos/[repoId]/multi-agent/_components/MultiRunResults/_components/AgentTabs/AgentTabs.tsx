"use client";

import { useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { Tabs, SeverityBadge } from "@devdigest/ui";
import type { AttributedFinding, MultiRun, MultiRunRun } from "@devdigest/shared/contracts/multi-agent";
import { FindingDetail } from "./_components/FindingDetail";

const srOnly: CSSProperties = { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" };

/** Run ids are null when the run was deleted, so the key falls back to the position. */
const tabKey = (r: MultiRunRun, i: number) => r.run_id ?? `deleted-${i}`;

export function AgentTabs({ multiRun, findings }: { multiRun: MultiRun; /** undefined = not loaded (yet) */ findings?: AttributedFinding[] }) {
  const t = useTranslations("multiAgentFindings");
  const [tab, setTab] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const keys = multiRun.runs.map(tabKey);
  const active = tab && keys.includes(tab) ? tab : (keys[0] ?? "");
  const idx = keys.indexOf(active ?? "");
  const run = multiRun.runs[idx];
  if (!run) return null;

  const list = run.run_id ? (findings ?? []).filter((x) => x.attribution.run_id === run.run_id) : [];
  const status = run.run_deleted || !run.status ? "deleted" : run.status;
  const selected = list.find((x) => x.finding.id === picked) ?? list[0];

  let empty: string | null = null;
  if (run.run_deleted) empty = t("runDeleted");
  else if (run.status === "failed" || run.status === "cancelled")
    empty = run.error ? t("failed", { error: run.error }) : t("failedNoError");
  else if (list.length === 0) empty = run.status === "done" && findings ? t("noFindings") : t("noFindingsYet");

  return (
    <div>
      <Tabs
        pad="0"
        value={active}
        onChange={setTab}
        tabs={multiRun.runs.map((r, i) => ({
          key: keys[i]!,
          label: `${r.agent_name ?? t("deletedAgent")} · ${t(`status.${r.run_deleted || !r.status ? "deleted" : r.status}`)}`,
        }))}
      />
      {/* The tab label already shows the status; this only announces it (NF-4). */}
      <div role="status" style={srOnly}>
        {t(`status.${status}`)}
      </div>
      {empty ? (
        <p role={run.status === "failed" ? "alert" : undefined}>{empty}</p>
      ) : (
        <div style={{ display: "flex", gap: 16, paddingTop: 12 }}>
          <ul aria-label={t("listLabel")} style={{ listStyle: "none", margin: 0, padding: 0, flex: "0 1 320px", minWidth: 200 }}>
            {list.map((x) => {
              const f = x.finding;
              const state = f.accepted_at ? "accepted" : f.dismissed_at ? "dismissed" : null;
              return (
                <li key={f.id}>
                  <button
                    onClick={() => setPicked(f.id)}
                    aria-pressed={selected?.finding.id === f.id}
                    style={{
                      display: "flex",
                      gap: 6,
                      alignItems: "center",
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 10px",
                      border: 0,
                      borderLeft: `2px solid ${selected?.finding.id === f.id ? "var(--accent)" : "transparent"}`,
                      background: selected?.finding.id === f.id ? "var(--bg-hover)" : "transparent",
                      color: "inherit",
                      font: "inherit",
                      cursor: "pointer",
                    }}
                  >
                    <SeverityBadge severity={f.severity} compact />
                    <span>{f.title}</span>
                    {state && <em style={{ fontSize: 11 }}>{t(`state.${state}`)}</em>}
                  </button>
                </li>
              );
            })}
          </ul>
          <div style={{ flex: 1, minWidth: 0 }}>
            {selected ? (
              <FindingDetail item={selected} prId={multiRun.pr_id} />
            ) : (
              <p>{t("selectFinding")}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
