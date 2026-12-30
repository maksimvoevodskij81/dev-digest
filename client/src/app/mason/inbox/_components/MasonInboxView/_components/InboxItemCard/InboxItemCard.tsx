"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { MasonInboxItem } from "@devdigest/shared/contracts/mason";
import { ItemText, MasonDecisionBar, useMasonLabel } from "@/components/mason-decision";
import { headingKind } from "@/components/mason-decision/helpers";
import { formatWhen } from "@/lib/mason";
import { s } from "./styles";

/** One open decision. Every Mason string is rendered as plain React text (AC-17). */
export function InboxItemCard({ item }: { item: MasonInboxItem }) {
  const t = useTranslations("masonInbox");
  const kind = useMasonLabel("kind");
  return (
    <li style={s.card}>
      <div style={s.head}>
        <Link href={`/mason/tickets/${encodeURIComponent(item.ticket)}`} style={s.ticket}>{item.ticket}</Link>
        <strong style={s.title}>{kind(headingKind(item))}</strong>
        <time dateTime={item.createdAt} title={item.createdAt} style={s.when}>{formatWhen(item.createdAt)}</time>
      </div>
      {/* the bar shows the title of a PR decision */}
      {item.kind !== "pr_decision" && <div style={s.text}><ItemText title={item.title} /></div>}
      {item.files.length > 0 && <div style={s.meta}>{t("files")}: {item.files.join(", ")}</div>}
      <MasonDecisionBar ticketKey={item.ticket} item={item} />
    </li>
  );
}
