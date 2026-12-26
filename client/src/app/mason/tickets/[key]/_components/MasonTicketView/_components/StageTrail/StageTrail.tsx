"use client";

import { useTranslations } from "next-intl";
import { s } from "../../styles";

export function StageTrail({ stages, current }: { stages: string[]; current: string }) {
  const t = useTranslations("masonTicket.stages");
  return (
    <section aria-labelledby="mt-stages">
      <h2 id="mt-stages" style={s.h2}>{t("title")}</h2>
      <ol style={s.list}>
        {stages.map((stage) => {
          const isCurrent = stage === current;
          return (
            <li key={stage} aria-current={isCurrent ? "step" : undefined} style={isCurrent ? s.current : undefined}>
              {stage}
              {isCurrent ? ` (${t("current")})` : ""}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
