"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { MasonInboxItem } from "@devdigest/shared/contracts/mason";
import { useDecideMason, useMasonRuns, useMasonTicket } from "@/lib/hooks/mason";
import { LOCKED, isMasonWorking } from "@/lib/mason";
import { notify } from "@/lib/toast";
import { Translate } from "@/components/translate";
import { choiceCommand, focusOnMount } from "./helpers";
import { PrDecisionPanel } from "./PrDecisionPanel";
import { s } from "./styles";

// Kinds where approve / reject mean something else get their own words: messages under `masonCommon.decision.<value>`.
const OWN_WORDS: Partial<Record<string, string>> = { stage_failed: "stageFailed." };

/** Approve and Reject for one open item. Other choices are shown as a terminal command only. */
export function MasonDecisionBar({ ticketKey, item }: { ticketKey: string; item: Pick<MasonInboxItem, "id" | "kind" | "title" | "choices"> }) {
  const t = useTranslations("masonCommon.decision");
  const ticket = useMasonTicket(ticketKey).data;
  const runs = useMasonRuns().data;
  const decide = useDecideMason(ticketKey, (why) => notify.error(t(`notStarted.${why}`, { key: ticketKey })));
  const [confirming, setConfirming] = useState<"approve" | "reject" | null>(null);

  // The engine refuses the plain Approve / Reject of a green PR: it has its own three choices. An old engine sends no `decision`: only text then.
  const isPr = item.kind === "pr_decision";
  const actions = (["approve", "reject"] as const).filter((c) => !isPr && item.choices.includes(c));
  const others = item.choices.filter((c) => c !== "approve" && c !== "reject");
  const closing = ticket?.traps.find((trap) => trap.code === "RUN_CLOSES_TICKET");
  const running = isMasonWorking(ticket?.traps) || (runs?.jobs.some((j) => j.key === ticketKey && j.state === "running") ?? false);
  // a notice: one button, nothing to refuse
  const notice = item.choices.length === 1 && actions[0] === "approve";
  const blocked = decide.isPending || running || !ticket;
  const words = OWN_WORDS[item.kind] ?? "";

  const decision = ticket?.open.find((o) => o.id === item.id)?.decision;
  if (isPr && decision) {
    return (
      <div style={s.bar}>
        <PrDecisionPanel key={decision.sha} ticketKey={ticketKey} decision={decision} blocked={blocked} canWrite={runs?.writesEnabled === true} />
      </div>
    );
  }

  function send(action: "approve" | "reject") {
    setConfirming(null);
    decide.mutate({ itemId: item.id, reject: action === "reject", title: item.title, confirmClose: closing !== undefined });
  }

  return (
    <div style={s.bar}>
      {isPr && <div>{item.title}<Translate text={item.title} /></div>}
      {actions.length > 0 && runs?.writesEnabled && (
        <>
          {ticket?.traps.filter((x) => x.code !== LOCKED).map((trap, i) => (
            <div key={i} style={s.note}>{t("trap", { say: trap.say })}</div>
          ))}
          {ticket?.next && <div style={s.note}>{ticket.next.why}{ticket.next.paid && ` ${t("nextPaid")}`}</div>}
          <div style={s.note}>{t(`${words}paid`)}</div>
          {confirming && (
            <div role="alert" tabIndex={-1} ref={focusOnMount} style={s.warn}>{t("closes", { key: ticketKey })}</div>
          )}
          <div style={s.row}>
            {confirming ? (
              // Other buttons, and Cancel first: a double click or a held Enter must not confirm.
              <>
                <Button key="cancel" size="sm" onClick={() => setConfirming(null)}>{t("cancel")}</Button>
                <Button key="confirm" size="sm" kind="danger" disabled={blocked} onClick={() => send(confirming)}>
                  {t(`${words}${confirming}Confirm`)}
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
                  aria-label={t(notice ? "gotItLabel" : `${words}${a}Label`, { id: item.id })}
                  onClick={() => (closing ? setConfirming(a) : send(a))}
                >
                  {notice ? t("gotIt") : t(`${words}${a}`)}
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
