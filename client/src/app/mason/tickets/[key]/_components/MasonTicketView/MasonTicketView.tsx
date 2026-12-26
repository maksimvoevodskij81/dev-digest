"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { MasonRunPanel } from "@/components/mason-decision";
import { MasonErrorState } from "@/components/mason-error-state";
import { MasonRefreshBar } from "@/components/mason-refresh-bar";
import { useMasonTicket } from "@/lib/hooks/mason";
import { ApiError } from "@/lib/api";
import { StageTrail } from "./_components/StageTrail";
import { ChildrenTable } from "./_components/ChildrenTable";
import { OpenItemsList } from "./_components/OpenItemsList";
import { TrapsList } from "./_components/TrapsList";
import { NextStep } from "./_components/NextStep";
import { s } from "./styles";

/* Ticket page. All Mason text (titles, say, why, files) is rendered as plain React text. */
export function MasonTicketView({ ticketKey }: { ticketKey: string }) {
  const t = useTranslations("masonTicket");
  const common = useTranslations("masonCommon");
  const q = useMasonTicket(ticketKey);
  const ticket = q.data;
  // A key that fails the pattern never fetches (query stays idle): same as "not found".
  const idle = !ticket && !q.error && q.fetchStatus === "idle";
  const notFound = idle || (q.error instanceof ApiError && q.error.status === 404);

  return (
    <AppShell crumb={[{ label: t("crumb"), href: "/mason" }, { label: ticketKey }]}>
      <div style={s.page}>
        <Link href="/mason">{common("backToBoard")}</Link>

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
            <header style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <h1 style={s.h1}>{t("title", { key: ticket.key })}</h1>
              <div style={s.meta}>
                <span>{t("header.kind")}: {ticket.kind}</span>
                {ticket.route && <span>{t("header.route")}: {ticket.route}</span>}
                <span>{t("header.stage")}: <span style={s.stagePill}>{ticket.stage}</span></span>
              </div>
              <MasonRefreshBar onRefresh={() => void q.refresh()} isFetching={q.isFetching} dataUpdatedAt={q.dataUpdatedAt} />
            </header>

            <StageTrail stages={ticket.stages} current={ticket.stage} />

            {ticket.park && (
              <section aria-labelledby="mt-park">
                <h2 id="mt-park" style={s.h2}>{t("park.title")}</h2>
                <p style={{ margin: 0 }}>{ticket.park}</p>
              </section>
            )}

            <ChildrenTable children={ticket.children} />
            <MasonRunPanel ticketKey={ticket.key} />
            <OpenItemsList ticketKey={ticket.key} items={ticket.open} />

            <section aria-labelledby="mt-decided">
              <h2 id="mt-decided" style={s.h2}>{t("decided.title")}</h2>
              {ticket.decidedNotHandled.length === 0 ? (
                <p style={s.muted}>{t("decided.empty")}</p>
              ) : (
                <ul style={s.list}>
                  {ticket.decidedNotHandled.map((id) => (
                    <li key={id}>{id}</li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="mt-tokens">
              <h2 id="mt-tokens" style={s.h2}>{t("tokens.title")}</h2>
              <ul style={s.list}>
                <li>{t("tokens.input")}: {ticket.tokens.input}</li>
                <li>{t("tokens.output")}: {ticket.tokens.output}</li>
                <li>{t("tokens.cacheRead")}: {ticket.tokens.cacheRead}</li>
                <li>{t("tokens.cacheWrite")}: {ticket.tokens.cacheWrite}</li>
              </ul>
            </section>

            <TrapsList traps={ticket.traps} />
            <NextStep next={ticket.next} />
          </>
        )}
      </div>
    </AppShell>
  );
}
