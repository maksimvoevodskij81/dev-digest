"use client";

import { useTranslations } from "next-intl";
import type { MasonTicket } from "@devdigest/shared/contracts/mason";
import { s } from "../../styles";

export function TrapsList({ traps }: { traps: MasonTicket["traps"] }) {
  const t = useTranslations("masonTicket.traps");
  return (
    <section aria-labelledby="mt-traps">
      <h2 id="mt-traps" style={s.h2}>{t("title")}</h2>
      {traps.length === 0 ? (
        <p style={s.muted}>{t("empty")}</p>
      ) : (
        <ul style={{ ...s.list, paddingLeft: 0, listStyle: "none", gap: 10 }}>
          {traps.map((trap, i) => (
            <li key={`${trap.code}-${i}`}>
              <div style={s.current}>{t("code")}: {trap.code}</div>
              <div>{t("say")}: {trap.say}</div>
              {trap.fix && <div>{t("fix")}: {trap.fix}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
