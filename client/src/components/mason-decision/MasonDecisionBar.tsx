"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { MasonInboxItem } from "@devdigest/shared/contracts/mason";
import { useDecideMason, useMasonRuns, useMasonTicket } from "@/lib/hooks/mason";
import { notify } from "@/lib/toast";
import { choiceCommand } from "./helpers";
import { PrDecisionPanel } from "./PrDecisionPanel";
import { s } from "./styles";

const focusOnMount = (el: HTMLElement | null) => el?.focus();

/** Approve and Reject for one open item. Other choices are shown as a terminal command only. */
export function MasonDecisionBar({ ticketKey, item }: { ticketKey: string; item: Pick<MasonInboxItem, "id" | "title" | "choices"> }) {
  const t = useTranslations("masonCommon.decision");
  const ticket = useMasonTicket(ticketKey).data;
  const runs = useMasonRuns().data;
  const decide = useDecideMason(ticketKey, (why) => notify.error(t(`notStarted.${why}`, { key: ticketKey })));
  const [confirming, setConfirming] = useState<"approve" | "reject" | null>(null);

  const actions = (["approve", "reject"] as const).filter((c) => item.choices.includes(c));
  const others = item.choices.filter((c) => c !== "approve" && c !== "reject");
  const closing = ticket?.traps.find((trap) => trap.code === "RUN_CLOSES_TICKET");
  const running = runs?.jobs.some((j) => j.key === ticketKey && j.state === "running") ?? false;
  // a notice: one button, nothing to refuse
  const notice = item.choices.length === 1 && actions[0] === "approve";
  const blocked = decide.isPending || running || !ticket;

  // The engine refuses the plain Approve / Reject of a green PR: it has its own three buttons. An old engine sends no `decision`: nothing is shown.
  const prDecision = ticket?.open.find((o) => o.id === item.id && o.kind === "pr_decision");
  if (prDecision) {
    return (
      <div style={s.bar}>
        {prDecision.decision && (
          <PrDecisionPanel key={prDecision.decision.sha} ticketKey={ticketKey} decision={prDecision.decision} blocked={blocked} canWrite={runs?.writesEnabled === true} />
        )}
      </div>
    );
  }

  function send(action: "approve" | "reject") {
    setConfirming(null);
    decide.mutate({ itemId: item.id, reject: action === "reject", title: item.title, confirmClose: closing !== undefined });
  }

  return (
    <div style={s.bar}>
      {actions.length > 0 && runs?.writesEnabled && (
        <>
          {ticket?.traps.map((trap, i) => (
            <div key={i} style={s.note}>{t("trap", { say: trap.say })}</div>
          ))}
          {ticket?.next && <div style={s.note}>{ticket.next.why}{ticket.next.paid && ` ${t("nextPaid")}`}</div>}
          <div style={s.note}>{t("paid")}</div>
          {confirming && (
            <div role="alert" tabIndex={-1} ref={focusOnMount} style={s.warn}>{t("closes", { key: ticketKey })}</div>
          )}
          <div style={s.row}>
            {confirming ? (
              // Other buttons, and Cancel first: a double click or a held Enter must not confirm.
              <>
                <Button key="cancel" size="sm" onClick={() => setConfirming(null)}>{t("cancel")}</Button>
                <Button key="confirm" size="sm" kind="danger" disabled={blocked} onClick={() => send(confirming)}>
                  {t(`${confirming}Confirm`)}
                </Button>
              </>
            ) : (
              actions.map((a) => (
                <Button
                  key={a}
                  size="sm"
                  kind={a === "approve" ? "primary" : "secondary"}
                  disabled={blocked}
                  loading={decide.isPending && decide.variables?.reject === (a === "reject")}
                  aria-label={t(notice ? "gotItLabel" : `${a}Label`, { id: item.id })}
                  onClick={() => (closing ? setConfirming(a) : send(a))}
                >
                  {notice ? t("gotIt") : t(a)}
                </Button>
              ))
            )}
            {running && <span style={s.note}>{t("running")}</span>}
          </div>
        </>
      )}
      {others.length > 0 && (
        <details>
          <summary style={{ ...s.note, cursor: "pointer" }}>{t("more")}</summary>
          {others.map((c) => (
            <div key={c} style={{ ...s.note, paddingTop: 4 }}>
              {c}: <code>{choiceCommand(c, ticketKey, item.id) ?? c}</code>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
