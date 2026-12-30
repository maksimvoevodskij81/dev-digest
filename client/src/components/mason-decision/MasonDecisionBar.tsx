"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { MasonInboxItem } from "@devdigest/shared/contracts/mason";
import { useDecideMason, useMasonRuns, useMasonTicket } from "@/lib/hooks/mason";
import { isMasonWorking, ownerTraps } from "@/lib/mason";
import { notify } from "@/lib/toast";
import { Translate } from "@/components/translate";
import { choiceCommand, focusOnMount } from "./helpers";
import { PrDecisionPanel } from "./PrDecisionPanel";
import { s } from "./styles";

// Kinds whose choices need their own words, one line per button that says what it does. The value is the message group under `masonCommon.decision`.
const OWN_WORDS: Partial<Record<string, "stageFailed" | "gate">> = { stage_failed: "stageFailed", gate_red: "gate" };
// The engine choices that can be a button, and their message keys.
const KEYS = { approve: "approve", "approve-no-devdigest": "skip", reject: "reject" } as const;
type Choice = keyof typeof KEYS;
// A closed or already merged PR: approve and reject both only close the message.
const CLOSE_ONLY = ["pr_closed", "merged_into_stack"];

/** The buttons for one open item. Other choices are shown as a terminal command only. */
export function MasonDecisionBar({ ticketKey, item }: { ticketKey: string; item: Pick<MasonInboxItem, "id" | "kind" | "title" | "choices" | "cause"> }) {
  const t = useTranslations("masonCommon.decision");
  const ticket = useMasonTicket(ticketKey).data;
  const runs = useMasonRuns().data;
  const decide = useDecideMason(ticketKey, (why) => notify.error(t(`notStarted.${why}`, { key: ticketKey })));
  const [confirming, setConfirming] = useState<Choice | null>(null);

  // The engine refuses the plain Approve / Reject of a green PR: it has its own three choices. An old engine sends no `decision`: only text then.
  const isPr = item.kind === "pr_decision";
  const closeOnly = item.kind === "gate_red" && CLOSE_ONLY.includes(item.cause ?? "");
  // `approve-no-devdigest` is a button on a gate_red only; on other items it stays a terminal command
  const buttons: Choice[] = item.kind === "gate_red" ? ["approve", "approve-no-devdigest", "reject"] : ["approve", "reject"];
  const actions = buttons.filter((c) => !isPr && item.choices.includes(c) && (!closeOnly || c === "approve"));
  const others = item.choices.filter((c) => !(buttons as string[]).includes(c));
  const closing = ticket?.traps.find((trap) => trap.code === "RUN_CLOSES_TICKET");
  const running = isMasonWorking(ticket?.traps) || (runs?.jobs.some((j) => j.key === ticketKey && j.state === "running") ?? false);
  // a notice: one button, nothing to refuse
  const notice = closeOnly || (item.choices.length === 1 && actions[0] === "approve");
  const blocked = decide.isPending || running || !ticket;
  const group = notice ? undefined : OWN_WORDS[item.kind];
  const primary: Choice = actions.includes("approve-no-devdigest") ? "approve-no-devdigest" : "approve";
  const sent = decide.variables && (decide.variables.reject ? "reject" : decide.variables.noDevdigest ? "approve-no-devdigest" : "approve");

  const decision = ticket?.open.find((o) => o.id === item.id)?.decision;
  if (isPr && decision) {
    return (
      <div style={s.bar}>
        <PrDecisionPanel key={decision.sha} ticketKey={ticketKey} decision={decision} blocked={blocked} canWrite={runs?.writesEnabled === true} />
      </div>
    );
  }

  function send(choice: Choice) {
    setConfirming(null);
    decide.mutate({ itemId: item.id, reject: choice === "reject", ...(choice === "approve-no-devdigest" && { noDevdigest: true }), title: item.title, confirmClose: closing !== undefined });
  }

  const word = (c: Choice) => t(group ? `${group}.${KEYS[c]}` : KEYS[c]);

  // What "Check again" does depends on why the gate stopped.
  function hint(c: Choice): string {
    if (group === "gate" && c === "approve") {
      if (item.cause?.startsWith("devdigest_")) return t("gate.approveHintDevdigest");
      if (item.cause === "ci_red" || item.cause === "no_ci") return t("gate.approveHintCi");
    }
    return t(`${group}.${KEYS[c]}Hint`);
  }

  return (
    <div style={s.bar}>
      {isPr && <div>{item.title}<Translate text={item.title} /></div>}
      {actions.length > 0 && runs?.writesEnabled && (
        <>
          {ticket && ownerTraps(ticket).map((trap, i) => (
            <div key={i} style={s.note}>{t("trap", { say: trap.say })}</div>
          ))}
          {ticket?.next && <div style={s.note}>{ticket.next.why}{ticket.next.paid && ` ${t("nextPaid")}`}</div>}
          <div style={s.note}>{t(group || closeOnly ? "runs" : "paid")}</div>
          {confirming && (
            <div role="alert" tabIndex={-1} ref={focusOnMount} style={s.warn}>{t("closes", { key: ticketKey })}</div>
          )}
          <div style={group && !confirming ? s.bar : s.row}>
            {confirming ? (
              // Other buttons, and Cancel first: a double click or a held Enter must not confirm.
              <>
                <Button key="cancel" size="sm" onClick={() => setConfirming(null)}>{t("cancel")}</Button>
                <Button key="confirm" size="sm" kind="danger" disabled={blocked} onClick={() => send(confirming)}>
                  {t(group ? `${group}.${KEYS[confirming]}Confirm` : `${KEYS[confirming]}Confirm`)}
                </Button>
              </>
            ) : (
              actions.map((c) => {
                const hintId = `${item.id}-${KEYS[c]}-hint`;
                const button = (
                  <Button
                    key={c}
                    size="sm"
                    kind={c === primary ? "primary" : "secondary"}
                    disabled={blocked}
                    loading={decide.isPending && sent === c}
                    aria-label={notice ? t("gotItLabel", { id: item.id }) : group ? t("actionLabel", { action: word(c), id: item.id }) : t(`${KEYS[c]}Label`, { id: item.id })}
                    aria-describedby={group ? hintId : undefined}
                    onClick={() => (closing ? setConfirming(c) : send(c))}
                  >
                    {notice ? t("gotIt") : word(c)}
                  </Button>
                );
                if (!group) return button;
                return (
                  <div key={c} style={s.row}>
                    {button}
                    <span id={hintId} style={s.note}>{hint(c)}</span>
                  </div>
                );
              })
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
