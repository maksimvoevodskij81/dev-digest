"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, EmptyState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { MasonErrorState } from "@/components/mason-error-state";
import { MasonRefreshBar } from "@/components/mason-refresh-bar";
import { ApiError } from "@/lib/api";
import { useMasonEpicBoard } from "@/lib/hooks/mason";
import { formatUsd, formatWhen, jiraIssueUrl } from "@/lib/mason";
import { EpicCard } from "./_components/EpicCard";
import { s } from "./styles";

/** Columns in reading order. A column name the page does not know goes after them, so no card is lost. */
const COLUMNS = ["needs_you", "questions", "waiting", "ready", "working", "pr_open", "done"];

/* Epic board. Read only: the only buttons are Refresh and Retry. */
export function EpicBoardView({ epicKey }: { epicKey: string }) {
  const t = useTranslations("masonEpic");
  const common = useTranslations("masonCommon");
  const q = useMasonEpicBoard(epicKey);
  const board = q.data;
  // A key that fails the pattern never fetches (query stays idle): same as "not found".
  const idle = !board && !q.error && q.fetchStatus === "idle";
  const notFound = idle || (q.error instanceof ApiError && q.error.status === 404);

  const names = board ? [...new Set([...COLUMNS, ...board.cards.map((c) => c.column)])] : [];
  const jira = board ? jiraIssueUrl(board.jiraBase, board.epic.key) : null;
  const planText = board ? planLine(board.plan, t) : "";

  return (
    <AppShell crumb={[{ label: t("crumb") }, { label: epicKey }]}>
      <div style={s.page}>
        <Link href="/mason">{common("backToBoard")}</Link>

        {notFound && (
          <div role="alert">
            <h1 style={s.title}>{t("notFound.title")}</h1>
            <p style={s.line}>{t("notFound.body")}</p>
          </div>
        )}
        {!notFound && q.isError && !board && <MasonErrorState error={q.error} onRetry={() => void q.refresh()} />}
        {!notFound && !q.isError && !board && (
          <div aria-label={t("loading")} style={s.skeleton}>
            <Skeleton height={40} />
            <Skeleton height={120} />
          </div>
        )}

        {board && (
          <>
            <header style={s.header}>
              <h1 style={s.title}>{t("title", { key: board.epic.key, title: board.epic.title })}</h1>
              <p style={s.line}>{t("readOnly")}</p>
              <p style={s.strong}>{planText}</p>
              {board.plan.error && <p style={s.line}>{t("plan.error", { error: board.plan.error })}</p>}
              <p style={s.line}>
                {t("header.merged", { merged: board.totals.merged, total: board.totals.tickets })}
                {" · "}
                {board.totals.costUnknown.length > 0
                  ? t("header.costUnknownFor", { cost: formatUsd(board.totals.costUsd), keys: board.totals.costUnknown.join(", ") })
                  : t("header.cost", { cost: formatUsd(board.totals.costUsd) })}
              </p>
              <p style={s.line}>
                {[
                  board.epic.stage && t("header.stage", { stage: board.epic.stage }),
                  board.epic.running && t("header.running"),
                  board.epic.parked ? t("header.parked") : null,
                  board.epic.closed ? t("header.closed") : null,
                  board.childrenAsOf && t("header.ticketsRead", { time: formatWhen(board.childrenAsOf) }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {board.problems.length > 0 && <p style={s.line}>{t("header.problems", { list: board.problems.join(", ") })}</p>}
              {board.epic.items.length > 0 && (
                <p style={s.line}>
                  {t("header.items", { count: board.epic.items.length })}{" "}
                  <Link href={`/mason/tickets/${encodeURIComponent(board.epic.key)}`}>{t("header.itemsLink")}</Link>
                </p>
              )}
              {jira && (
                <a href={jira} target="_blank" rel="noopener noreferrer" aria-label={t("jira", { key: board.epic.key })}>
                  {t("card.jira")}
                </a>
              )}
              <MasonRefreshBar onRefresh={() => void q.refresh()} isFetching={q.isFetching} dataUpdatedAt={q.dataUpdatedAt} />
            </header>

            {q.isError && (
              <div role="alert" style={s.alert}>
                <span>{t("notUpdatedSince", { time: q.dataUpdatedAt ? new Date(q.dataUpdatedAt).toLocaleTimeString() : "?" })}</span>
                <Button kind="secondary" size="sm" icon="RefreshCw" onClick={() => void q.refresh()}>
                  {common("retry")}
                </Button>
              </div>
            )}

            {board.cards.length === 0 ? (
              <EmptyState icon="Workflow" title={t("empty.title")} body={t("empty.body")} />
            ) : (
              <div role="region" aria-label={t("board.label")} tabIndex={0} style={s.scroll}>
                <div style={s.columns}>
                  {names.map((name) => {
                    const cards = board.cards.filter((c) => c.column === name);
                    // A known empty column stays with "0"; an unknown name only appears with its cards.
                    if (cards.length === 0 && !COLUMNS.includes(name)) return null;
                    return (
                      <section key={name} aria-labelledby={`epic-col-${name}`} style={s.column}>
                        <h2 id={`epic-col-${name}`} style={s.columnTitle}>
                          {t.has(`column.${name}`) ? t(`column.${name}`) : name} ({cards.length})
                        </h2>
                        {cards.length === 0 ? (
                          <p style={s.line}>{t("board.emptyColumn")}</p>
                        ) : (
                          <ul style={s.cards}>
                            {cards.map((c) => (
                              <li key={c.key}>
                                <EpicCard card={c} jiraBase={board.jiraBase} />
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

function planLine(
  plan: { status: string; version: number | null; approvedAt: string | null },
  t: ReturnType<typeof useTranslations>,
): string {
  const known = ["none", "waiting", "edited", "unreadable"];
  if (plan.status === "approved") {
    return plan.version !== null && plan.approvedAt
      ? t("plan.approved", { version: plan.version, time: formatWhen(plan.approvedAt) })
      : t("plan.approvedNoVersion");
  }
  return known.includes(plan.status) ? t(`plan.${plan.status}`) : t("plan.other", { status: plan.status });
}
