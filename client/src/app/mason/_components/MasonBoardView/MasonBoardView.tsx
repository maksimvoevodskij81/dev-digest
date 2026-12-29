"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { useMasonLabel } from "@/components/mason-decision";
import { MasonErrorState } from "@/components/mason-error-state";
import { MasonRefreshBar } from "@/components/mason-refresh-bar";
import { PageContainer, tableCard } from "@/components/page-shell";
import { TONE } from "@/lib/tone";
import { useMasonBoard } from "@/lib/hooks/mason";
import { filterBoard, formatUsd, needsOwner, sortBoard, splitBoard, totalTokens, type MasonFilter } from "@/lib/mason";
import { s } from "./styles";

const STATUS_TONE = { parked: "warn", needsYou: "warn", working: "accent", done: "ok" } as const;

export function MasonBoardView() {
  const stage = useMasonLabel("stage");
  const t = useTranslations("masonBoard");
  const common = useTranslations("masonCommon");
  const [filter, setFilter] = React.useState<MasonFilter>("all");
  const board = useMasonBoard();

  const [tab, setTab] = React.useState<"active" | "archive">("active");

  const split = board.data ? splitBoard(board.data) : null;
  const sorted = sortBoard(split ? (tab === "active" ? split.active : split.archive) : []);
  const tickets = tab === "active" ? filterBoard(sorted, filter) : sorted;
  const skipped = split?.skipped ?? [];
  const oldFlow = split?.oldFlow ?? [];
  const loaded = !board.isLoading && !board.isError && board.data;

  return (
    <AppShell crumb={[{ label: t("title") }]}>
      <PageContainer
        title={t("title")}
        subtitle={t("subtitle")}
        actions={<MasonRefreshBar onRefresh={board.refresh} isFetching={board.isFetching} dataUpdatedAt={board.dataUpdatedAt} />}
      >
        <div style={s.toolbar}>
          {tab === "active" && (
          <div role="group" aria-label={t("filter.label")} style={s.filters}>
            <Button kind={filter === "all" ? "primary" : "secondary"} size="sm" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
              {t("filter.all")}
            </Button>
            <Button kind={filter === "needs" ? "primary" : "secondary"} size="sm" aria-pressed={filter === "needs"} onClick={() => setFilter("needs")}>
              {t("filter.needs")}
            </Button>
          </div>
          )}
          <Link href="/mason/inbox" style={s.link}>{t("inboxLink")}</Link>
        </div>

        {/* Epics stay here after they are done and moved to Archive. */}
        {loaded && board.data.tickets.some((x) => x.kind === "epic") && (
          <nav aria-label={t("epics.label")} style={s.epics}>
            <span>{t("epics.label")}:</span>
            {board.data.tickets.filter((x) => x.kind === "epic").map((x) => (
              <Link key={x.key} href={`/mason/epics/${encodeURIComponent(x.key)}`}>{x.key}</Link>
            ))}
          </nav>
        )}

        {loaded && split && (
          <div role="tablist" aria-label={t("tabs.label")} style={s.tabs}>
            {(["active", "archive"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                id={`mason-tab-${k}`}
                aria-selected={tab === k}
                aria-controls={tab === k ? `mason-panel-${k}` : undefined}
                tabIndex={tab === k ? 0 : -1}
                onClick={() => setTab(k)}
                onKeyDown={(e) => {
                  // roving tabs: arrows, Home and End move between Active and Archive
                  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
                  e.preventDefault();
                  const next = e.key === "Home" ? "active" : e.key === "End" ? "archive" : k === "active" ? "archive" : "active";
                  setTab(next);
                  document.getElementById(`mason-tab-${next}`)?.focus();
                }}
                style={s.tab(tab === k)}
              >
                {t(`tabs.${k}`, { count: k === "archive" ? split.archive.length + split.oldFlow.length : split.active.length })}
              </button>
            ))}
          </div>
        )}

        {board.isError && <MasonErrorState error={board.error} onRetry={board.refresh} />}
        {board.isLoading && (
          <div aria-label={common("loading")} style={s.skeleton}>
            <Skeleton height={40} />
            <Skeleton height={40} />
            <Skeleton height={40} />
          </div>
        )}

        {loaded && (
          <div role="tabpanel" id={`mason-panel-${tab}`} aria-labelledby={`mason-tab-${tab}`} style={s.panel}>
            {tab === "active" && split && split.active.length === 0 && (
              <EmptyState icon="Workflow" title={t("empty.title")} body={t("empty.body")} />
            )}
            {tab === "active" && split && split.active.length > 0 && tickets.length === 0 && (
              <EmptyState icon="Workflow" title={t("emptyFilter.title")} body={t("emptyFilter.body")} />
            )}
            {tab === "archive" && split && split.archive.length === 0 && oldFlow.length === 0 && (
              <EmptyState icon="Workflow" title={t("emptyArchive.title")} body={t("emptyArchive.body")} />
            )}
        {tickets.length > 0 && (
          <div style={tableCard}>
          <table style={s.table} aria-label={t("table.label")}>
            <thead>
              <tr>
                {(["key", "status", "stage", "openItems", "cost"] as const).map((k) => (
                  <th key={k} scope="col" style={s.th}>{t(`table.${k}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tickets.map((item) => {
                const total = totalTokens(item.tokens);
                const status = item.park !== null ? "parked" : needsOwner(item) ? "needsYou" : item.stage === "done" ? "done" : "working";
                return (
                  <tr key={item.key}>
                    <td style={s.td}>
                      <Link href={`/mason/tickets/${encodeURIComponent(item.key)}`} style={s.link}>{item.key}</Link>
                      {item.kind !== "ticket" && <span style={s.kind}>{item.kind}</span>}
                    </td>
                    <td style={s.td}>
                      <Badge {...TONE[STATUS_TONE[status]]} dot>{t(`table.${status}`)}</Badge>
                      {item.park !== null && <div style={s.why}>{item.park}</div>}
                    </td>
                    <td style={s.td}>{stage(item.stage)}</td>
                    <td style={s.td}>{item.openItems}</td>
                    <td
                      style={s.td}
                      title={item.tokens && total !== null ? t("table.tokensTitle", { total: total.toLocaleString("en-US"), input: item.tokens.input, output: item.tokens.output }) : undefined}
                    >
                      {formatUsd(item.costUsd)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}

            {tab === "active" && skipped.length > 0 && (
              <details>
                <summary style={s.skipped}>{t("skipped.summary", { count: skipped.length })}</summary>
                <ul style={s.skippedList}>
                  {skipped.map((k) => (
                    <li key={k.key}>{t("skipped.item", { key: k.key, reason: k.reason })}</li>
                  ))}
                </ul>
              </details>
            )}
            {tab === "archive" && oldFlow.length > 0 && (
              <details>
                <summary style={s.skipped}>{t("oldFlow.summary", { count: oldFlow.length })}</summary>
                <ul style={s.skippedList}>
                  {oldFlow.map((k) => (
                    <li key={k.key}>{t("oldFlow.item", { key: k.key })}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </PageContainer>
    </AppShell>
  );
}
