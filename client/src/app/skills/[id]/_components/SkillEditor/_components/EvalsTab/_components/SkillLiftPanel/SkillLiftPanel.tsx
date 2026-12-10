/* SkillLiftPanel - lift of the skill over the latest finished FULL paired run (P-40, P-41, P-43).
   Newer subset runs never replace it. Sign + text carry the meaning, not colour. */
"use client";

import { useTranslations } from "next-intl";
import type { EvalPairing } from "@devdigest/shared/contracts/eval-pipeline";
import { useEvalOverview } from "@/lib/hooks";
import { formatCost, formatDelta, formatPct } from "@/components/eval-metrics";
import { latestFinishedFullPaired, isSingleArmSkillRun } from "@/lib/eval-selectors";
import { COUNT_KEYS, METRICS, hasNoChange } from "./helpers";

const box = { border: "1px solid var(--border)", borderRadius: 8, padding: 12 } as const;

export function SkillLiftPanel({ skillId }: { skillId: string }) {
  const t = useTranslations("eval");
  const { data } = useEvalOverview("skill", skillId);
  const history = data?.history ?? [];
  const run = latestFinishedFullPaired(history);
  const pairing: EvalPairing | null | undefined = run?.pairing;

  if (!run || !pairing) {
    const single = history.some(isSingleArmSkillRun);
    return (
      <section aria-label={t("lift.title")} style={box}>
        <strong>{t("lift.title")}</strong>
        <p style={{ margin: "4px 0 0", color: "var(--text-muted)" }}>
          {single ? t("runs.singleArm") : t("lift.none")}
        </p>
      </section>
    );
  }

  return (
    <section aria-label={t("lift.title")} style={box}>
      <strong>{t("lift.title")}</strong>
      <div style={{ display: "flex", gap: 12, marginTop: 8, flexWrap: "wrap" }}>
        {METRICS.map(({ key, label }) => (
          <div key={key} data-testid={`lift-tile-${key}`} style={{ ...box, minWidth: 150 }}>
            <div style={{ fontWeight: 600 }}>{t(`lift.${label}`)}</div>
            <div>
              {t("lift.with")}: {formatPct(pairing.with[key])}
            </div>
            <div>
              {t("lift.without")}: {formatPct(pairing.without[key])}
            </div>
            <div>
              {t("lift.lift")}: {formatDelta(pairing.lift[key])}
            </div>
          </div>
        ))}
      </div>
      {hasNoChange(pairing) && <p role="status">{t("lift.noChange")}</p>}
      <ul style={{ display: "flex", gap: 16, listStyle: "none", padding: 0, margin: "8px 0" }}>
        {COUNT_KEYS.map((k) => (
          <li key={k}>
            {t(`lift.counts.${k}`)}: {pairing.effects[k]}
          </li>
        ))}
      </ul>
      <div>{t("lift.extraCost", { amount: formatCost(pairing.cost.extra_per_case_usd) })}</div>
      <div style={{ color: "var(--text-muted)" }}>
        {t("lift.basis", { paired: pairing.paired_cases, excluded: pairing.excluded_cases })}
      </div>
    </section>
  );
}
