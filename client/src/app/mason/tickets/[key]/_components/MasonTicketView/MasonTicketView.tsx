"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { MasonRunPanel } from "@/components/mason-decision";
import { MasonErrorState } from "@/components/mason-error-state";
import { MasonRefreshBar } from "@/components/mason-refresh-bar";
import { TicketActions } from "@/components/mason-ticket-actions";
import { Translate } from "@/components/translate";
import { ActivityPanel, WorkTime } from "@/components/mason-progress";
import { useMasonBoard, useMasonTicket } from "@/lib/hooks/mason";
import { ApiError } from "@/lib/api";
import { inReview, isMasonWorking, ownerTraps } from "@/lib/mason";
import { StageTrail } from "./_components/StageTrail";
import { ChildrenTable } from "./_components/ChildrenTable";
import { OpenItemsList } from "./_components/OpenItemsList";
import { TrapsList } from "./_components/TrapsList";
import { NextStep } from "./_components/NextStep";
import { TestSection } from "./_components/TestSection";
import { s } from "./styles";

/* Ticket page. All Mason text (titles, say, why, files) is rendered as plain React text. */
export function MasonTicketView({ ticketKey }: { ticketKey: string }) {
  const t = useTranslations("masonTicket");
  const common = useTranslations("masonCommon");
  const q = useMasonTicket(ticketKey);
  const ticket = q.data;
  // `explain` has no Jira title, the board has
  const board = useMasonBoard().data;
  const row = board?.tickets.find((x) => x.key === ticketKey);
  const jiraTitle = [...(board?.tickets ?? []), ...(board?.closed ?? [])].find((x) => x.key === ticketKey)?.title;
  // The engine calls its own running job a trap. For the reader it is good news, not a warning.
  const working = isMasonWorking(ticket?.traps);
  // A key that fails the pattern never fetches (query stays idle): same as "not found".
  const idle = !ticket && !q.error && q.fetchStatus === "idle";
  const notFound = idle || (q.error instanceof ApiError && q.error.status === 404);

  return (
    <AppShell crumb={[{ label: t("crumb"), href: "/mason" }, { label: ticketKey }]}>
      <div style={s.page}>
        <Link href="/mason" style={s.muted}>{common("backToBoard")}</Link>

        {notFound && (
          <div role="alert">
            <h1 style={s.h1}>{t("notFound.title")}</h1>
            <p style={s.muted}>{t("notFound.body")}</p>
          </div>
        )}
        {!notFound && q.isError && <MasonErrorState error={q.error} onRetry={() => void q.refresh()} />}
        {!notFound && !q.isError && !ticket && (
          <div aria-label={common("loading")}>
            <Skeleton height={40} />
          </div>
        )}

        {ticket && !q.isError && (
          <>
            <header style={s.header}>
              <div style={{ minWidth: 0 }}>
                <div style={s.row}>
                  <h1 style={s.h1}>{t("title", { key: ticket.key })}</h1>
                  {ticket.open.some((o) => !inReview(o)) && <Badge color="var(--warn)" bg="var(--warn-bg)" dot>{t("header.needsYou")}</Badge>}
                </div>
                {jiraTitle && <p style={s.jiraTitle}>{jiraTitle}</p>}
                {ticket.children.length > 0 && (
                  <p style={s.sub}>
                    {ticket.children.length === 1
                      ? `${ticket.children[0]!.title} · ${ticket.children[0]!.repo}`
                      : t("header.tasks", { count: ticket.children.length })}
                  </p>
                )}
              </div>
              <div style={s.actions}>
                <MasonRefreshBar onRefresh={() => void q.refresh()} isFetching={q.isFetching} dataUpdatedAt={q.dataUpdatedAt} />
                <TicketActions ticketKey={ticket.key} />
              </div>
            </header>

            <StageTrail stages={ticket.stages} current={ticket.stage} working={working} />
            <ActivityPanel working={working} activity={ticket.activity} />
            {row?.workMs !== undefined && <p style={s.sub}>{common(working ? "progress.workTimeNow" : "progress.workTime")} <WorkTime workMs={row.workMs} workingSince={row.workingSince} /></p>}

            {ticket.park && (
              <section aria-labelledby="mt-park" style={s.warnCard}>
                <h2 id="mt-park" style={s.h2}>{t("park.title")}</h2>
                <p style={{ margin: 0 }}>{ticket.park}</p>
                <Translate text={ticket.park} />
              </section>
            )}

            <TrapsList traps={ownerTraps(ticket)} />
            <MasonRunPanel ticketKey={ticket.key} />
            <OpenItemsList ticketKey={ticket.key} items={ticket.open} />
            <ChildrenTable children={ticket.children} />
            {ticket.children.map((c, i) =>
              c.test && (
                <TestSection
                  key={c.id}
                  ticketKey={ticket.key}
                  child={c}
                  test={c.test}
                  named={ticket.children.length > 1}
                  working={working}
                  // the open items say why there are no buttons; without them the first section does
                  offNote={ticket.open.length === 0 && i === ticket.children.findIndex((x) => x.test)}
                />
              ),
            )}

            <details style={s.card}>
              <summary style={s.summary}>{t("details")}</summary>
              <div style={{ display: "flex", flexDirection: "column", gap: 16, paddingTop: 12 }}>
                <div style={s.meta}>
                  <span>{t("header.kind")}: {ticket.kind}</span>
                  {ticket.route && <span>{t("header.route")}: {ticket.route}</span>}
                  <span>{t("header.stage")}: {ticket.stage}</span>
                  <span>{t("tokens.input")}: {ticket.tokens.input}</span>
                  <span>{t("tokens.output")}: {ticket.tokens.output}</span>
                  <span>{t("tokens.cacheRead")}: {ticket.tokens.cacheRead}</span>
                  <span>{t("tokens.cacheWrite")}: {ticket.tokens.cacheWrite}</span>
                </div>
                {ticket.decidedNotHandled.length > 0 && <div style={s.meta}>{t("decided.title")}: {ticket.decidedNotHandled.join(", ")}</div>}
                <NextStep next={ticket.next} />
              </div>
            </details>
          </>
        )}
      </div>
    </AppShell>
  );
}
