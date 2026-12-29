"use client";

import { useTranslations } from "next-intl";
import { s } from "../../styles";

/* Stages before the current one are done, after it are still ahead. A current stage that is
   not in the list (unknown to this UI) marks nothing as done. */
export function StageTrail({ stages, current }: { stages: string[]; current: string }) {
  const t = useTranslations("masonTicket.stages");
  const at = stages.indexOf(current);
  return (
    <section aria-label={t("title")}>
      <ol style={s.trail}>
        {stages.map((stage, i) => {
          const done = at >= 0 && i < at;
          const now = i === at;
          return (
            <li key={stage} aria-current={now ? "step" : undefined} style={{ ...s.stage, ...(done && s.stageDone), ...(now && s.stageNow) }}>
              {done && <span aria-hidden="true">✓ </span>}
              {t.has(`label.${stage}`) ? t(`label.${stage}`) : stage.replaceAll("_", " ")}
              {(done || now) && <span style={s.srOnly}>{` (${t(done ? "done" : "current")})`}</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
