"use client";

import { useTranslations } from "next-intl";
import type { MasonTicket } from "@devdigest/shared/contracts/mason";
import { MasonDecisionBar } from "@/components/mason-decision";
import { s } from "../../styles";

export function OpenItemsList({ ticketKey, items }: { ticketKey: string; items: MasonTicket["open"] }) {
  const t = useTranslations("masonTicket.open");
  return (
    <section aria-labelledby="mt-open">
      <h2 id="mt-open" style={s.h2}>{t("title")}</h2>
      {items.length === 0 ? (
        <p style={s.muted}>{t("empty")}</p>
      ) : (
        <ul style={{ ...s.list, paddingLeft: 0, listStyle: "none", gap: 12 }}>
          {items.map((it) => (
            <li key={it.id}>
              <div style={s.current}>{it.title}</div>
              <div style={s.meta}>
                <span>{t("id")}: {it.id}</span>
                <span>{t("kind")}: {it.kind}</span>
                <span>{t("child")}: {it.child ?? t("none")}</span>
                <span>{t("createdAt")}: {it.createdAt}</span>
                <span>{t("depth")}: {it.depth}</span>
              </div>
              <div style={s.meta}>
                <span>{t("files")}: {it.files.length > 0 ? it.files.join(", ") : t("none")}</span>
              </div>
              <div style={s.meta}>
                <span>{t("choices")}: {it.choices.length > 0 ? it.choices.join(" | ") : t("none")}</span>
              </div>
              <MasonDecisionBar ticketKey={ticketKey} item={it} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
