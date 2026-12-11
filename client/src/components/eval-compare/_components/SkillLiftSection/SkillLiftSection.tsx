/* Skill lift in Compare: base -> head lift per metric with a signed change, effect changes
   per case, and warnings (host differs, a side without a paired run). Text, not colour alone. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalCompareSkill } from "@devdigest/shared/contracts/eval-pipeline.js";
import { LIFT_ROWS, deltaText, hasSingleArmSide, liftText } from "./helpers";
import { s } from "../../styles";

export function SkillLiftSection({ skill }: { skill: EvalCompareSkill }) {
  const t = useTranslations("eval");
  const effect = (e: string) =>
    e === "absent" || e === "single_arm" ? t(`compare.skill.${e}`) : t(`runs.effect.${e as "helped"}`);

  return (
    <section aria-label={t("compare.skill.title")}>
      <h3 style={s.heading}>{t("compare.skill.title")}</h3>
      {skill.host_differs && (
        <div role="alert" style={s.warning}>
          {t("compare.skill.hostDiffers")}
        </div>
      )}
      {hasSingleArmSide(skill) && (
        <p role="status" style={s.hint}>
          {t("compare.skill.olderSingleArm")}
        </p>
      )}
      <div style={s.cards}>
        {LIFT_ROWS.map((r) => (
          <div key={r.key} style={s.card} data-testid={`skill-lift-${r.key}`}>
            <div style={s.cardLabel}>{t(`dashboard.metrics.${r.label}`)}</div>
            <div style={s.cardValues}>
              <span style={s.oldValue} aria-label={t("compare.skill.baseLift")}>
                {liftText(skill.base_lift, r.key)}
              </span>
              <span aria-hidden="true">→</span>
              <span style={s.newValue} aria-label={t("compare.skill.headLift")}>
                {liftText(skill.head_lift, r.key)}
              </span>
              <span style={s.delta} aria-label={t("compare.skill.delta")}>
                {deltaText(skill, r.key)}
              </span>
            </div>
          </div>
        ))}
      </div>
      {skill.effect_changes.length > 0 && (
        <>
          <h4 style={s.heading}>{t("compare.skill.effectChanges")}</h4>
          <ul style={s.list}>
            {skill.effect_changes.map((c) => (
              <li key={c.case_id}>
                {c.case_name}: {effect(c.base)} → {effect(c.head)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
