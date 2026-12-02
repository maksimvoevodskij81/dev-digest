"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import { useIntent, useRecomputeIntent } from "../../../../../../../../../lib/hooks/intent";
import { s } from "./styles";

interface IntentCardProps {
  prId: string;
}

function ScopeList({
  title,
  items,
  kind,
  emptyText,
}: {
  title: string;
  items: string[];
  kind: "in" | "out";
  emptyText: string;
}) {
  const I = kind === "in" ? Icon.Check : Icon.X;
  const color = kind === "in" ? "var(--ok)" : "var(--text-muted)";
  return (
    <div>
      <div style={s.listTitle}>{title}</div>
      {items.length === 0 ? (
        <div style={s.muted}>{emptyText}</div>
      ) : (
        <ul style={s.list}>
          {items.map((it, i) => (
            <li key={`${i}-${it}`} style={s.item}>
              <I size={14} style={{ ...s.itemIcon, color }} />
              <span>{it}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function IntentCard({ prId }: IntentCardProps) {
  const t = useTranslations("intent");
  const { data, isLoading, isError } = useIntent(prId);
  const recompute = useRecomputeIntent(prId);
  // A failed load or recompute must stay visible even when a cached intent is shown.
  const failed = isError || recompute.isError;

  const action = (
    <Button
      kind="secondary"
      size="sm"
      icon="RefreshCw"
      loading={recompute.isPending}
      onClick={() => recompute.mutate()}
    >
      {recompute.isPending ? t("recomputing") : t("recompute")}
    </Button>
  );

  return (
    <section>
      <SectionLabel icon="Sparkles" right={action}>
        {t("title")}
      </SectionLabel>
      <div style={s.card}>
        {isLoading || (recompute.isPending && !data) ? (
          <div style={s.skeletons} aria-busy="true" aria-label={t("computing")}>
            <Skeleton height={16} />
            <Skeleton height={16} width="70%" />
          </div>
        ) : failed && !data ? (
          <div role="alert" style={s.errorText}>
            {t("error")}
          </div>
        ) : data ? (
          <>
            {failed && (
              <div role="alert" style={s.errorText}>
                {t("staleError")}
              </div>
            )}
            <blockquote style={s.quote}>{data.intent}</blockquote>
            <div style={s.lists}>
              <ScopeList title={t("inScope")} items={data.in_scope} kind="in" emptyText={t("emptyList")} />
              <ScopeList title={t("outOfScope")} items={data.out_of_scope} kind="out" emptyText={t("emptyList")} />
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
