"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, EmptyState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { MasonErrorState } from "@/components/mason-error-state";
import { MasonRefreshBar } from "@/components/mason-refresh-bar";
import { useMasonBoard } from "@/lib/hooks/mason";
import { filterBoard, formatUsd, needsOwner, sortBoard, splitBoard, totalTokens, type MasonFilter } from "@/lib/mason";
import { s } from "./styles";

export function MasonBoardView() {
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
      <div style={s.page}>
        <div style={s.head}>
          <div style={{ flex: 1 }}>
            <h1 style={s.title}>{t("title")}</h1>
            <p style={s.subtitle}>{t("subtitle")}</p>
          </div>
          <Link href="/mason/inbox">{t("inboxLink")}</Link>
        </div>

        <div style={s.toolbar}>
          <MasonRefreshBar onRefresh={board.refresh} isFetching={board.isFetching} dataUpdatedAt={board.dataUpdatedAt} />
          {tab === "active" && (
          <div role="group" aria-label={t("filter.label")} style={s.filters}>
            <Button kind="secondary" size="sm" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
              {t("filter.all")}
            </Button>
            <Button kind="secondary" size="sm" aria-pressed={filter === "needs"} onClick={() => setFilter("needs")}>
              {t("filter.needs")}
            </Button>
          </div>
          )}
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
          <table style={s.table} aria-label={t("table.label")}>
            <thead>
              <tr>
                <th scope="col" style={s.th}>{t("table.key")}</th>
                <th scope="col" style={s.th}>{t("table.kind")}</th>
                <th scope="col" style={s.th}>{t("table.stage")}</th>
                <th scope="col" style={s.th}>{t("table.park")}</th>
                <th scope="col" style={s.th}>{t("table.openItems")}</th>
                <th scope="col" style={s.th}>{t("table.tokens")}</th>
                <th scope="col" style={s.th}>{t("table.cost")}</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((item) => {
                const total = totalTokens(item.tokens);
                return (
                  <tr key={item.key}>
                    <td style={s.td}>
                      <Link href={`/mason/tickets/${encodeURIComponent(item.key)}`}>{item.key}</Link>
                      {needsOwner(item) && <span style={s.badge}>{t("table.needsYou")}</span>}
                    </td>
                    <td style={s.td}>{item.kind}</td>
                    <td style={s.td}>{item.stage}</td>
                    <td style={s.td}>{item.park ?? "-"}</td>
                    <td style={s.td}>{item.openItems}</td>
                    <td
                      style={s.td}
                      title={item.tokens ? t("table.tokensTitle", { input: item.tokens.input, output: item.tokens.output }) : undefined}
                    >
                      {total === null ? "-" : total.toLocaleString("en-US")}
                    </td>
                    <td style={s.td}>{formatUsd(item.costUsd)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

            {tab === "active" && skipped.length > 0 && (
              <div>
                <p style={s.skipped}>{t("skipped.summary", { count: skipped.length })}</p>
                <ul style={s.skippedList}>
                  {skipped.map((k) => (
                    <li key={k.key}>{t("skipped.item", { key: k.key, reason: k.reason })}</li>
                  ))}
                </ul>
              </div>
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
      </div>
    </AppShell>
  );
}
