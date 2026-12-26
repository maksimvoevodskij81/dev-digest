"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { MasonInboxItem } from "@devdigest/shared/contracts/mason";
import { MasonDecisionBar } from "@/components/mason-decision";
import { s } from "./styles";

/** One open decision. Every Mason string is rendered as plain React text (AC-17). */
export function InboxItemCard({ item }: { item: MasonInboxItem }) {
  const t = useTranslations("masonInbox");
  return (
    <li style={s.card}>
      <div style={s.title}>{item.title}</div>
      <div style={s.meta}>
        <span>
          <span style={s.label}>{t("ticket")}: </span>
          <Link href={`/mason/tickets/${encodeURIComponent(item.ticket)}`}>{item.ticket}</Link>
        </span>
        <span>
          <span style={s.label}>{t("kind")}: </span>
          {item.kind}
        </span>
        <span>
          <span style={s.label}>{t("depth.label")}: </span>
          {t(`depth.${item.depth}`)}
        </span>
        <span>
          <span style={s.label}>{t("createdAt")}: </span>
          <time dateTime={item.createdAt}>{item.createdAt}</time>
        </span>
      </div>
      <div style={s.meta}>
        <span style={s.label}>{t("files")}</span>
      </div>
      {item.files.length === 0 ? (
        <div style={s.meta}>{t("noFiles")}</div>
      ) : (
        <ul style={s.sub}>
          {item.files.map((f, i) => (
            <li key={`${i}-${f}`}>{f}</li>
          ))}
        </ul>
      )}
      <div style={s.meta}>
        <span style={s.label}>{t("choices")}</span>
      </div>
      {item.choices.length === 0 ? (
        <div style={s.meta}>{t("noChoices")}</div>
      ) : (
        <ul style={s.sub}>
          {item.choices.map((c, i) => (
            <li key={`${i}-${c}`}>{c}</li>
          ))}
        </ul>
      )}
      <MasonDecisionBar ticketKey={item.ticket} item={item} />
    </li>
  );
}
