/* WhatMatters — the short view a model writes on request. It only adds to the page: the full list
   stays below, every item links to its source, and texts the model did not place are named. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { Translate } from "@/components/translate";
import type { DiscussionSummary, SummaryItem, SummaryRef } from "@devdigest/shared/contracts/pr-discussion.js";
import { useDiscussionSummary, useGenerateDiscussionSummary } from "@/lib/hooks/external-findings";
import { safeCommentUrl } from "@/lib/external-findings";
import { s } from "../../styles";

const COLOR = { must: "var(--crit)", should: "var(--warn)", optional: "var(--border)" } as const;

function Source({ r }: { r: SummaryRef }) {
  const url = safeCommentUrl(r.html_url);
  const label = r.place ? `${r.author} · ${r.place.split("/").pop()}` : r.author;
  if (!url) return <span title={r.place ?? undefined}>{label}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" style={s.link} title={r.place ?? undefined}>
      {label}
    </a>
  );
}

function Item({ item }: { item: SummaryItem }) {
  const t = useTranslations("externalFindings.summary");
  return (
    <article style={{ ...s.card(false), borderLeftColor: COLOR[item.importance] }}>
      <div style={s.row}>
        <span style={s.chip}>{t(`importance.${item.importance}`)}</span>
        {item.raised_by_rule && <span style={s.chip}>{t("raised")}</span>}
        <span style={s.itemTitle}>{item.title}</span>
      </div>
      <div style={s.text}>{item.detail}</div>
      <div style={s.hint}>
        {t(`code.${item.code_check}`)}
        {item.code_note && ` ${item.code_note}`}
      </div>
      <Translate text={[item.title, item.detail, item.code_note].filter(Boolean).join("\n")} />
      {item.sources.map((r) => (
        <div key={r.id} style={s.row}>
          <Source r={r} />
          <blockquote style={s.quote}>
            {r.quote_by !== r.author && `${r.quote_by}: `}
            {r.quote}
          </blockquote>
          {(r.more_comments > 0 || r.more_words > 0) && (
            <span style={s.hint}>{t("more", { comments: r.more_comments, words: r.more_words })}</span>
          )}
        </div>
      ))}
    </article>
  );
}

function SetAside({ list }: { list: DiscussionSummary["no_action"] }) {
  return (
    <ul style={s.foldedList}>
      {list.map(({ ref, reason }) => (
        <li key={ref.id} style={s.hint}>
          <Source r={ref} /> {reason}
          <Translate text={reason} />
        </li>
      ))}
    </ul>
  );
}

export function WhatMatters({ prId, fingerprint }: { prId: string; fingerprint: string }) {
  const t = useTranslations("externalFindings.summary");
  const { data, isError } = useDiscussionSummary(prId);
  const generate = useGenerateDiscussionSummary(prId);
  const sum = data?.summary ?? null;
  const look = sum?.no_action.filter((n) => n.look) ?? [];
  const quiet = sum?.no_action.filter((n) => !n.look) ?? [];

  return (
    <section style={s.section} aria-label={t("title")}>
      <div style={{ ...s.row, justifyContent: "space-between" }}>
        <h3 style={s.heading}>
          {t("title")}
          {sum && ` (${sum.items.length})`}
        </h3>
        <Button
          size="sm"
          icon="Sparkles"
          loading={generate.isPending}
          disabled={generate.isPending}
          onClick={() => generate.mutate()}
        >
          {t(generate.isPending ? "running" : sum ? "again" : "start")}
        </Button>
      </div>
      {generate.isError && (
        <div role="alert" style={s.alert}>
          {t("failed", { reason: generate.error.message })}
        </div>
      )}
      {isError && (
        <div role="alert" style={s.alert}>
          {t("loadFailed")}
        </div>
      )}
      {!sum && !generate.isError && !isError && <div style={s.hint}>{t("intro")}</div>}
      {sum && (
        <>
          {sum.fingerprint !== fingerprint && (
            <div role="alert" style={s.alert}>
              {t("stale")}
            </div>
          )}
          {sum.unplaced.length > 0 && (
            <div role="alert" style={s.alert}>
              {t("unplaced", { count: sum.unplaced.length })}
              {sum.unplaced.map((r) => (
                <Source key={r.id} r={r} />
              ))}
            </div>
          )}
          {sum.dropped > 0 && (
            <div role="alert" style={s.alert}>
              {t("dropped", { count: sum.dropped })}
            </div>
          )}
          {sum.items.length === 0 && sum.dropped === 0 && sum.unplaced.length === 0 && <div style={s.hint}>{t("nothing")}</div>}
          {sum.items.map((item, i) => (
            <Item key={i} item={item} />
          ))}
          {look.length > 0 && (
            <div>
              <div style={s.summary}>
                {t("look")} ({look.length})
              </div>
              <SetAside list={look} />
            </div>
          )}
          {quiet.length > 0 && (
            <details>
              <summary style={s.summary}>
                {t("noAction")} ({quiet.length})
              </summary>
              <SetAside list={quiet} />
            </details>
          )}
          <div style={s.hint}>
            {t("made", { model: sum.model, time: new Date(sum.generated_at).toLocaleString() })}
            {sum.cost_usd != null && ` · $${sum.cost_usd.toFixed(3)}`}. {t("caution")}
          </div>
        </>
      )}
    </section>
  );
}
