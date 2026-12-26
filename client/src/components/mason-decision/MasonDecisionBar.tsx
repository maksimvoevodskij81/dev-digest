"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { MasonInboxItem } from "@devdigest/shared/contracts/mason";
import { useDecideMason, useMasonRuns, useMasonTicket } from "@/lib/hooks/mason";
import { notify } from "@/lib/toast";
import { choiceCommand } from "./helpers";
import { s } from "./styles";

/** Approve and Reject for one open item. Other choices are shown as a terminal command only. */
export function MasonDecisionBar({ ticketKey, item }: { ticketKey: string; item: Pick<MasonInboxItem, "id" | "title" | "choices"> }) {
  const t = useTranslations("masonCommon.decision");
  const ticket = useMasonTicket(ticketKey).data;
  const runs = useMasonRuns().data;
  const decide = useDecideMason(ticketKey);
  const [confirming, setConfirming] = useState<"approve" | "reject" | null>(null);

  const actions = (["approve", "reject"] as const).filter((c) => item.choices.includes(c));
  const others = item.choices.filter((c) => c !== "approve" && c !== "reject");
  const closing = ticket?.traps.find((trap) => trap.code === "RUN_CLOSES_TICKET");
  const running = runs?.jobs.some((j) => j.key === ticketKey && j.state === "running") ?? false;
  const blocked = decide.isPending || running || !ticket;

  function send(action: "approve" | "reject") {
    if (closing && confirming !== action) {
      setConfirming(action);
      return;
    }
    setConfirming(null);
    decide.mutate(
      { itemId: item.id, reject: action === "reject", title: item.title, confirmClose: closing !== undefined },
      { onSuccess: (r) => { if (r.notStarted) notify.error(t(`notStarted.${r.notStarted}`, { key: ticketKey })); } },
    );
  }

  return (
    <div style={s.bar}>
      {actions.length > 0 && runs?.writesEnabled && (
        <>
          {ticket?.traps.map((trap, i) => (
            <div key={i} style={s.note}>{t("trap", { say: trap.say })}</div>
          ))}
          {ticket?.next && <div style={s.note}>{ticket.next.why}</div>}
          <div style={s.note}>{t("paid")}</div>
          {confirming && <div role="alert" style={s.warn}>{t("closes", { key: ticketKey })}</div>}
          <div style={s.row}>
            {actions.map((a) => (
              <Button
                key={a}
                size="sm"
                kind={a === "approve" ? "primary" : "secondary"}
                disabled={blocked}
                loading={decide.isPending && decide.variables?.reject === (a === "reject")}
                aria-label={t(`${a}Label`, { id: item.id })}
                onClick={() => send(a)}
              >
                {t(confirming === a ? `${a}Confirm` : a)}
              </Button>
            ))}
            {running && <span style={s.note}>{t("running")}</span>}
          </div>
        </>
      )}
      {others.map((c) => (
        <div key={c} style={s.note}>
          {t("terminal", { choice: c })} <code>{choiceCommand(c, ticketKey, item.id) ?? c}</code>
        </div>
      ))}
    </div>
  );
}
