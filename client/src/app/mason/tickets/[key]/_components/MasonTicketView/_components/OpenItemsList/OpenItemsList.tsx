"use client";

import { useTranslations } from "next-intl";
import type { MasonTicket } from "@devdigest/shared/contracts/mason";
import { ItemText, MasonButtonsOffNote, MasonDecisionBar, useMasonLabel } from "@/components/mason-decision";
import { headingKind } from "@/components/mason-decision/helpers";
import { inReview } from "@/lib/mason";
import { s } from "../../styles";

export function OpenItemsList({ ticketKey, items }: { ticketKey: string; items: MasonTicket["open"] }) {
  const t = useTranslations("masonTicket.open");
  const kind = useMasonLabel("kind");
  const mine = items.filter((o) => !inReview(o)).length;
  return (
    <section aria-labelledby="mt-open">
      <h2 id="mt-open" style={s.h2}>{items.length > 0 && mine === 0 ? t("inReview") : t("title", { count: mine })}</h2>
      {items.length === 0 ? (
        <p style={s.muted}>{t("empty")}</p>
      ) : (
        <>
        <MasonButtonsOffNote />
        <ul style={{ ...s.list, paddingLeft: 0, listStyle: "none", gap: 12 }}>
          {items.map((it) => (
            <li key={it.id} style={s.item}>
              {/* the bar shows the title of a PR decision */}
              {it.kind !== "pr_decision" && (
                <div>
                  <div style={s.itemTitle}>{kind(headingKind(it))}</div>
                  <div style={s.sub}><ItemText title={it.title} /></div>
                </div>
              )}
              {it.files.length > 0 && <div style={s.meta}>{t("files")}: {it.files.join(", ")}</div>}
              <MasonDecisionBar ticketKey={ticketKey} item={it} />
              <details>
                <summary style={s.summary}>{t("more")}</summary>
                <div style={{ ...s.meta, paddingTop: 6 }}>
                  <span>{t("id")}: {it.id}</span>
                  <span>{t("kind")}: {it.kind}</span>
                  <span>{t("child")}: {it.child ?? t("none")}</span>
                  <span>{t("createdAt")}: {it.createdAt}</span>
                  <span>{t("depth")}: {it.depth}</span>
                  <span>{t("choices")}: {it.choices.length > 0 ? it.choices.join(" | ") : t("none")}</span>
                </div>
              </details>
            </li>
          ))}
        </ul>
        </>
      )}
    </section>
  );
}
