"use client";

import { useTranslations } from "next-intl";
import { s } from "../../styles";

/* Stages before the current one are done, after it are still ahead. A current stage that is
   not in the list (unknown to this UI) marks nothing as done. */
export function StageTrail({ stages, current }: { stages: string[]; current: string }) {
  const t = useTranslations("masonTicket.stages");
  const at = stages.indexOf(current);
  return (
    <section aria-labelledby="mt-stages">
      <h2 id="mt-stages" style={s.h2}>{t("title")}</h2>
      <ol style={s.trail}>
        {stages.map((stage, i) => {
          if (i === at) {
            return (
              <li key={stage} aria-current="step" style={s.stageNow}>
                <span aria-hidden="true">▶</span>
                {stage}
                <span style={s.nowBadge}>{t("current")}</span>
              </li>
            );
          }
          const done = at >= 0 && i < at;
          return (
            <li key={stage} style={done ? s.stageDone : s.stageAhead}>
              <span aria-hidden="true" style={done ? s.doneMark : s.aheadMark}>{done ? "✓" : "○"}</span>
              {stage}
              {done ? <span style={s.srOnly}>{` (${t("done")})`}</span> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
