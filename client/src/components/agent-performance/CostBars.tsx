"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PerfCostSegment } from "@devdigest/shared";
import { formatCost } from "../ci-runs-table";
import { NO_DATA } from "../run-cost-badge/format";
import { formatPct } from "./helpers";
import { s } from "./styles";

/** Simple labelled horizontal bars with $ and % and a total line (the split adds up to the total). */
export function CostBars({ title, segments }: { title: string; segments: PerfCostSegment[] }) {
  const t = useTranslations("agentPerformance.cost");
  const total = segments.reduce((sum, x) => sum + x.value, 0);
  const share = (v: number) => (total > 0 ? v / total : 0);
  return (
    <section aria-label={title} style={{ ...s.tile, flex: "1 1 320px" }}>
      <h3 style={{ margin: 0, fontSize: 14 }}>{title}</h3>
      {segments.length === 0 ? (
        <p style={{ margin: 0, ...s.hint }}>{t("none")}</p>
      ) : (
        <>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {segments.map((x, i) => (
              <li key={`${i}-${x.label}`}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
                  <span>{x.label}</span>
                  <span className="tnum">
                    {formatCost(x.value, NO_DATA)} · {formatPct(share(x.value))}
                  </span>
                </div>
                <div aria-hidden style={{ height: 6, borderRadius: 99, background: "var(--bg-hover)" }}>
                  <div style={{ width: `${share(x.value) * 100}%`, height: "100%", borderRadius: 99, background: "var(--accent)" }} />
                </div>
              </li>
            ))}
          </ul>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600, fontSize: 13 }}>
            <span>{t("total")}</span>
            <span className="tnum">{formatCost(total, NO_DATA)}</span>
          </div>
        </>
      )}
    </section>
  );
}
