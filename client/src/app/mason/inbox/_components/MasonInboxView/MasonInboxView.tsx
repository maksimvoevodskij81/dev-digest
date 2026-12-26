"use client";

import { useTranslations } from "next-intl";
import { EmptyState, Skeleton, Toggle } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { MasonRunPanel } from "@/components/mason-decision";
import { MasonErrorState } from "@/components/mason-error-state";
import { MasonRefreshBar } from "@/components/mason-refresh-bar";
import { useQueryClient } from "@tanstack/react-query";
import { useUpdateSettings } from "@/lib/hooks/core";
import { masonKeys, useMasonInbox, useMasonRuns } from "@/lib/hooks/mason";
import { InboxItemCard } from "./_components/InboxItemCard";
import { s } from "./styles";

export function MasonInboxView() {
  const t = useTranslations("masonInbox");
  const tc = useTranslations("masonCommon");
  const q = useMasonInbox();
  const runs = useMasonRuns().data;
  const settings = useUpdateSettings();
  const qc = useQueryClient();
  // The server already sorts newest first; the view keeps the order.
  const items = q.data?.items ?? [];

  return (
    <AppShell crumb={[{ label: t("crumbMason"), href: "/mason" }, { label: t("title") }]}>
      <div style={s.page}>
        <div style={s.header}>
          <div style={{ flex: 1 }}>
            <h1 style={s.title}>{t("title")}</h1>
            <p style={s.subtitle}>{t("subtitle")}</p>
          </div>
          <MasonRefreshBar onRefresh={() => void q.refresh()} isFetching={q.isFetching} dataUpdatedAt={q.dataUpdatedAt} />
        </div>

        {runs && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <Toggle
              on={runs.writesEnabled}
              onChange={(v) =>
                settings.mutate({ mason_writes_enabled: v }, { onSuccess: () => qc.invalidateQueries({ queryKey: masonKeys.runs }) })
              }
            />
            {tc("writes.label")}
          </label>
        )}
        <MasonRunPanel />

        {q.isError && <MasonErrorState error={q.error} onRetry={() => void q.refresh()} />}
        {q.isLoading && (
          <div aria-label={tc("loading")} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <Skeleton height={80} />
            <Skeleton height={80} />
          </div>
        )}
        {!q.isLoading && !q.isError && q.data && items.length === 0 && (
          <EmptyState icon="Workflow" title={t("emptyTitle")} body={t("emptyBody")} />
        )}
        {!q.isError && items.length > 0 && (
          <ul aria-label={t("listLabel")} style={s.list}>
            {items.map((item) => (
              <InboxItemCard key={item.id} item={item} />
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
