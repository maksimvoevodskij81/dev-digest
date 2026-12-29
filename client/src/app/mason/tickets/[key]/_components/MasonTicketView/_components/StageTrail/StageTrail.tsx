"use client";

import { useTranslations } from "next-intl";
import { useMasonLabel } from "@/components/mason-decision";
import { WAVE } from "@/components/mason-progress";
import { s } from "../../styles";

/* Stages before the current one are done, after it are still ahead. A current stage that is
   not in the list (unknown to this UI) marks nothing as done. */
export function StageTrail({ stages, current, working = false }: { stages: string[]; current: string; working?: boolean }) {
  const t = useTranslations("masonTicket.stages");
  const label = useMasonLabel("stage");
  const at = stages.indexOf(current);
  return (
    <section aria-label={t("title")}>
      <ol style={s.trail}>
        {stages.map((stage, i) => {
          const done = at >= 0 && i < at;
          const now = i === at;
          return (
            <li key={stage} aria-current={now ? "step" : undefined} style={{ ...s.stage, ...(done && s.stageDone), ...(now && s.stageNow), ...(now && working && s.stageWave) }}>
              {now && working && <span aria-hidden="true" style={{ ...s.wave, ...WAVE }} />}
              {done && <span aria-hidden="true">✓ </span>}
              {label(stage)}
              {(done || now) && <span style={s.srOnly}>{` (${t(done ? "done" : "current")})`}</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
