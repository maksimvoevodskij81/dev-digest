/* Metric trend (AC-49..AC-53): recall / precision / grounding per finished full run.
   Lines are broken at dataset-version boundaries; hover or focus shows a tooltip;
   a visually hidden table carries the same values. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { EvalRunTrendPoint } from "@devdigest/shared/contracts/eval-pipeline";
import { formatCost, formatPct } from "@/components/eval-metrics";
import { datasetVersions, formatRanAt, hasMixedDatasets, splitByDataset, yMinFor } from "./helpers";
import { SERIES, s } from "./styles";

const W = 800;
const H = 240;
const PAD = { l: 40, r: 16, t: 12, b: 16 };

export function MetricTrendChart({ points }: { points: EvalRunTrendPoint[] }) {
  const t = useTranslations("eval");
  const [active, setActive] = useState<number | null>(null);
  const segments = splitByDataset(points);
  const ordered = segments.flatMap((g) => g.points);
  const mixed = hasMixedDatasets(ordered);
  const values = ordered.flatMap((p) => SERIES.map((k) => p[k.key]).filter((v): v is number => v != null));
  const yMin = yMinFor(values);
  const n = ordered.length;
  const x = (i: number) => PAD.l + (n <= 1 ? (W - PAD.l - PAD.r) / 2 : (i * (W - PAD.l - PAD.r)) / (n - 1));
  const y = (v: number) => PAD.t + (1 - (v - yMin) / (1 - yMin || 1)) * (H - PAD.t - PAD.b);
  const ticks = Array.from({ length: Math.round((1 - yMin) * 10) / 2 + 1 }, (_, i) => Math.round((yMin + i * 0.2) * 10) / 10).filter((v) => v <= 1);

  let offset = 0;
  const placed = segments.map((g) => {
    const start = offset;
    offset += g.points.length;
    return { ...g, start };
  });
  const act = active != null ? ordered[active] : undefined;
  const colW = n <= 1 ? W - PAD.l - PAD.r : (W - PAD.l - PAD.r) / (n - 1);

  return (
    <section style={s.wrap} aria-label={t("dashboard.metricTrend")}>
      <div style={s.head}>
        <span style={s.title}>{t("dashboard.metricTrend")}</span>
        <div style={s.legend}>
          {SERIES.map((k) => (
            <span key={k.key} style={s.legendItem}>
              <span style={s.swatch(k.color)} aria-hidden />
              {t(`dashboard.legend.${k.legend}`)}
            </span>
          ))}
        </div>
      </div>
      {mixed && (
        <div role="note" style={s.warning}>
          {t("trend.mixedDatasets", { versions: datasetVersions(ordered) })}
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} style={s.svg} aria-hidden={false} role="group" aria-label={t("trend.tableCaption")}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeWidth={1} />
            <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--text-secondary)">
              {v.toFixed(1)}
            </text>
          </g>
        ))}
        {placed.slice(1).map((g) => {
          const bx = (x(g.start - 1) + x(g.start)) / 2;
          return (
            <g key={`b${g.start}`} data-testid="dataset-boundary">
              <line x1={bx} x2={bx} y1={PAD.t} y2={H - PAD.b} stroke="var(--text-secondary)" strokeDasharray="4 4" />
              <text x={bx + 4} y={PAD.t + 10} fontSize={10} fill="var(--text-secondary)">
                {t("trend.boundary")} v{g.dataset_version}
              </text>
            </g>
          );
        })}
        {SERIES.map((k) =>
          placed.map((g) => {
            const pts = g.points
              .map((p, i) => (p[k.key] == null ? null : `${x(g.start + i)},${y(p[k.key] as number)}`))
              .filter(Boolean);
            return pts.length > 1 ? (
              <polyline key={`${k.key}${g.start}`} data-testid="trend-segment" points={pts.join(" ")} fill="none"
                stroke={k.color} strokeWidth={2} strokeDasharray={k.dash} strokeLinejoin="round" />
            ) : null;
          }),
        )}
        {SERIES.map((k) =>
          ordered.map((p, i) =>
            p[k.key] == null ? null : (
              <circle key={`${k.key}${p.run_id}`} cx={x(i)} cy={y(p[k.key] as number)} r={active === i ? 5 : 4}
                fill={k.color} stroke="var(--bg-surface)" strokeWidth={2} />
            ),
          ),
        )}
        {ordered.map((p, i) => (
          <g key={p.run_id} tabIndex={0} role="img" data-testid="trend-hit"
            aria-label={`${formatRanAt(p.ran_at)} ${p.prompt_version_label}`}
            onFocus={() => setActive(i)} onBlur={() => setActive(null)}
            onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}>
            <rect x={x(i) - colW / 2} y={PAD.t} width={Math.max(colW, 24)} height={H - PAD.t - PAD.b} fill="transparent" />
          </g>
        ))}
      </svg>
      {act && (
        <div role="tooltip" style={s.tooltip((x(active!) / W) * 100)}>
          {(
            [
              [t("trend.tooltip.ranAt"), formatRanAt(act.ran_at)],
              [t("trend.tooltip.model"), act.model],
              [t("trend.tooltip.promptVersion"), act.prompt_version_label],
              [t("trend.tooltip.dataset"), `v${act.dataset_version}`],
              [t("trend.tooltip.cost"), formatCost(act.cost_usd)],
              [t("trend.tooltip.trials"), String(act.trials)],
              [t("dashboard.legend.recall"), formatPct(act.recall)],
              [t("dashboard.legend.precision"), formatPct(act.precision)],
              [t("dashboard.legend.citation"), formatPct(act.grounding_pass_rate)],
            ] as [string, string][]
          ).map(([k, v]) => (
            <div key={k} style={s.tipRow}>
              <span>{k}</span>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
      )}
      <table style={s.srOnly}>
        <caption>{t("trend.tableCaption")}</caption>
        <thead>
          <tr>
            {[t("trend.tooltip.ranAt"), t("trend.tooltip.model"), t("trend.tooltip.promptVersion"), t("trend.tooltip.dataset"),
              t("trend.tooltip.cost"), t("trend.tooltip.trials"), t("dashboard.legend.recall"), t("dashboard.legend.precision"),
              t("dashboard.legend.citation")].map((h) => <th key={h}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {ordered.map((p) => (
            <tr key={p.run_id}>
              <td>{formatRanAt(p.ran_at)}</td>
              <td>{p.model}</td>
              <td>{p.prompt_version_label}</td>
              <td>v{p.dataset_version}</td>
              <td>{formatCost(p.cost_usd)}</td>
              <td>{p.trials}</td>
              <td>{formatPct(p.recall)}</td>
              <td>{formatPct(p.precision)}</td>
              <td>{formatPct(p.grounding_pass_rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
