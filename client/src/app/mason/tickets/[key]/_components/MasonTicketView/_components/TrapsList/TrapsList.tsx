"use client";

import { useTranslations } from "next-intl";
import type { MasonTicket } from "@devdigest/shared/contracts/mason";
import { Translate } from "@/components/translate";
import { s } from "../../styles";

export function TrapsList({ traps }: { traps: MasonTicket["traps"] }) {
  const t = useTranslations("masonTicket.traps");
  if (traps.length === 0) return null;
  return (
    <section aria-labelledby="mt-traps" style={s.warnCard}>
      <h2 id="mt-traps" style={s.h2}>{t("title")}</h2>
      <ul style={{ ...s.list, paddingLeft: 0, listStyle: "none", gap: 10 }}>
        {traps.map((trap, i) => (
          <li key={`${trap.code}-${i}`}>
            <div>{trap.say}</div>
            {trap.fix && <div style={s.muted}>{t("fix")}: {trap.fix}</div>}
            <Translate text={[trap.say, trap.fix].filter(Boolean).join("\n")} />
          </li>
        ))}
      </ul>
    </section>
  );
}
