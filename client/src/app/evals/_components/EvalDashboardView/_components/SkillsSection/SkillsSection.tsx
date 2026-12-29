/* Skills on the Eval Dashboard (SA-6): lift + helped/hurt from `last_full`, ran at from `last_run`.
   "never run" only when there is no finished run at all. */
"use client";

import { useTranslations } from "next-intl";
import type { EvalDashboardSkillRow } from "@devdigest/shared/contracts/eval-pipeline";
import { formatDelta } from "../../../../../../components/eval-metrics";
import { tableCard } from "../../../../../../components/page-shell";
import { formatDate } from "../../helpers";
import { s } from "../../styles";

export function SkillsSection({ skills }: { skills: readonly EvalDashboardSkillRow[] }) {
  const t = useTranslations("eval");
  if (skills.length === 0) return null;
  return (
    <section aria-labelledby="skills-section-title">
      <h2 id="skills-section-title" style={s.h2}>{t("dashboard.skills.title")}</h2>
      <div style={tableCard}>
      <table style={s.table}>
        <thead>
          <tr>
            {["skill", "host", "recallLift", "ranAt"].map((k) => (
              <th key={k} style={s.th}>{t(`dashboard.skills.${k}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {skills.map((sk) => {
            const pairing = sk.last_full?.pairing ?? null;
            return (
              <tr key={sk.skill_id}>
                <td style={s.td}>{sk.name}</td>
                <td style={s.td}>{sk.host_agent_name ?? "-"}</td>
                {sk.last_run ? (
                  <>
                    <td style={s.td}>
                      {pairing ? (
                        <>
                          {formatDelta(pairing.lift.recall)}{" "}
                          <span style={s.muted}>
                            {t("dashboard.skills.helpedHurt", { helped: pairing.effects.helped, hurt: pairing.effects.hurt })}
                          </span>
                        </>
                      ) : (
                        <span style={s.muted}>{t("dashboard.skills.noPairedRun")}</span>
                      )}
                    </td>
                    <td style={s.td} className="mono">{formatDate(sk.last_run.started_at)}</td>
                  </>
                ) : (
                  <td style={{ ...s.td, ...s.muted }} colSpan={2}>{t("dashboard.skills.neverRun")}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </section>
  );
}
