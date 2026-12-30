"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import { MASON_PR_TEXT_MAX, type MasonPrDecision } from "@devdigest/shared/contracts/mason";
import { ConfirmDeleteModal } from "@/components/confirm-modal";
import { usePrDecisionMason } from "@/lib/hooks/mason";
import { TONE } from "@/lib/tone";
import { notify } from "@/lib/toast";
import { Translate } from "@/components/translate";
import { CodeText } from "./CodeText";
import { focusOnMount, prStep } from "./helpers";
import { ReviewMessageModal } from "./ReviewMessageModal";
import { s } from "./styles";

const STEP_TONE = { review: "accent", waiting: "neutral", changes: "warn", merge: "ok" } as const;
type Ask = "finish" | "recheck";

/** A green PR on its way into main: what is done, what is missing, and one next step. Mount it with `key={decision.sha}`. */
export function PrDecisionPanel({ ticketKey, decision, blocked, canWrite }: { ticketKey: string; decision: MasonPrDecision; blocked: boolean; canWrite: boolean }) {
  const t = useTranslations("masonCommon.prDecision");
  const tc = useTranslations("masonCommon.decision");
  const send = usePrDecisionMason(ticketKey, (why) => notify.error(tc(`notStarted.${why}`, { key: ticketKey })));
  const id = useId();
  const { step, primary } = prStep(decision);
  const { approval, number } = decision;
  const by = approval?.by.join(", ") || t("colleague");
  const said = step === "changes" ? (approval?.said ?? "") : "";
  const [open, setOpen] = useState<Ask | null>(null);
  const [sharing, setSharing] = useState(false);
  // null: not touched, so a later answer of a colleague can still fill it
  const [typed, setTyped] = useState<Record<Ask, string | null>>({ finish: null, recheck: null });
  const text = (a: Ask) => typed[a] ?? (a === "finish" && said ? said : decision.recommend === a ? decision.ask : "");
  // the risks the open window was about: a poll can bring other ones for the same commit, then the owner is asked again
  const risks = JSON.stringify(decision.open);
  const [asked, setAsked] = useState<string | null>(null);
  const confirming = step === "merge" && asked === risks;

  const risky = decision.open.length > 0;
  const sha = decision.sha.slice(0, 8);
  const off = blocked || send.isPending;
  const pending = (a: string) => send.isPending && send.variables?.action === a;
  const target = { child: decision.child, sha: decision.sha };
  const code = (line: string) => <CodeText text={line} prUrl={decision.url} sha={decision.sha} />;
  const riskLine = risky ? t("openRisks", { count: decision.open.length }) : t("noOpenRisks");
  // Mason's advice counts only when it is the next step: "merge" makes no sense before the approval
  const advised = primary !== null && primary === decision.recommend ? t("recommended", { action: t(`action.${primary}`) }) : null;
  // one icon for the whole advice: the reason, what Mason would ask for, and the risks belong together
  const advice = [
    said && t("changesBy", { by }),
    said,
    advised,
    !said && decision.why,
    decision.ask && t("askText", { ask: decision.ask }),
    risky && [riskLine, ...decision.open.map((r) => `- ${r}`)].join("\n"),
  ].filter(Boolean).join("\n");
  // a request joins the text that is already there, so two can go in one paid run; it sends nothing
  const withRequest = (request: string) => {
    const now = text("finish").trim();
    return now.includes(request) ? now : [now, request].filter(Boolean).join(" ");
  };
  // a ready phrase of Mason for "finish": it fills the field and sends nothing
  const requestButton = (ready: string, describedBy: string) => {
    if (!canWrite) return null;
    const used = open === "finish" && text("finish").includes(ready);
    const fits = withRequest(ready).length <= MASON_PR_TEXT_MAX;
    return (
      <>
        <Button
          icon={used ? "Check" : undefined}
          disabled={off || used || !fits}
          aria-describedby={describedBy}
          onClick={() => {
            setTyped({ ...typed, finish: withRequest(ready) });
            setOpen("finish");
          }}
        >
          {t(used ? "suggest.used" : "suggest.use")}
        </Button>
        {!used && !fits && <span style={s.note}>{t("suggest.noRoom")}</span>}
      </>
    );
  };
  // what an approver asked for is already shown at the top
  const comments = (decision.comments ?? []).filter((c) => !(said && approval?.by.includes(c.by)));
  const request = t("message", { number, key: ticketKey, url: decision.url });
  const copyRequest = async () => {
    try {
      await navigator.clipboard.writeText(request);
      notify.success(t("requestCopied"));
    } catch {
      setSharing(true); // the browser blocks the clipboard: the window lets the owner copy by hand
    }
  };
  const dash = (v: string) => v.trim().startsWith("-");
  const kind = (a: string) => (primary === a ? "primary" : "secondary");

  const check = (ok: boolean, label: string, note?: string) => (
    <li style={s.check}>
      {ok ? (
        <Icon.CheckCircle size={15} aria-hidden="true" style={{ color: "var(--ok)", flex: "none" }} />
      ) : (
        <Icon.Clock size={15} aria-hidden="true" style={{ color: "var(--warn)", flex: "none" }} />
      )}
      <span>{label}</span>
      {note && <span style={{ ...s.note, marginLeft: "auto" }}>{note}</span>}
    </li>
  );

  const form = (a: Ask) => (
    <div style={s.bar}>
      <label htmlFor={`${id}-${a}`} style={s.label}>{t(`${a}Label`)}</label>
      <textarea
        id={`${id}-${a}`}
        key={a}
        ref={focusOnMount}
        style={s.field}
        rows={2}
        value={text(a)}
        maxLength={MASON_PR_TEXT_MAX}
        disabled={off}
        aria-invalid={dash(text(a))}
        aria-describedby={dash(text(a)) ? `${id}-${a}-hint` : undefined}
        onChange={(e) => setTyped({ ...typed, [a]: e.target.value })}
      />
      {dash(text(a)) && <div id={`${id}-${a}-hint`} style={s.warn}>{t("noDash")}</div>}
      <div style={s.row}>
        <Button
          kind="primary"
          disabled={off || text(a).trim() === "" || dash(text(a))}
          loading={pending(a)}
          // the engine takes one line
          onClick={() => send.mutate({ action: a, ...target, text: text(a).trim().replace(/\s+/g, " ") })}
        >
          {t(`${a}Send`)}
        </Button>
        <Button kind="tertiary" onClick={() => setOpen(null)}>{t("cancel")}</Button>
        <span style={s.note}>{t(`hint.${a}`)}</span>
      </div>
    </div>
  );

  return (
    <section aria-label={t("title", { number })} style={{ ...s.bar, gap: 16 }}>
      <div style={{ ...s.row, justifyContent: "space-between" }}>
        <span style={s.row}>
          <strong style={s.title}>{t("title", { number })}</strong>
          <Badge {...TONE[STEP_TONE[step]]} dot>{t(`step.${step}`)}</Badge>
        </span>
        {/^https?:\/\//.test(decision.url) && (
          <a href={decision.url} target="_blank" rel="noopener noreferrer" style={s.link}>
            {t("pr", { number })} <Icon.ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
      </div>

      <div style={s.advice}>
        {said && (
          <>
            <strong>{t("changesBy", { by })}</strong>
            <div>{said}</div>
          </>
        )}
        {advised && <strong>{advised}</strong>}
        {!said && <div>{decision.why}</div>}
      </div>

      <ul style={s.checks} aria-label={t("checks")}>
        {check(true, t("ci"))}
        {check(!risky, riskLine)}
        {approval && check(step === "merge", t("approval"), t(`approvalNote.${step}`, { by }))}
      </ul>

      {comments.length > 0 && (
        <section aria-label={t("comments.title")} style={s.bar}>
          <strong style={s.label}>{t("comments.title")}</strong>
          {comments.map((c, i) => {
            const view = t(`comments.${c.verdict === "real" || c.verdict === "false_positive" ? c.verdict : "unclear"}`, { why: c.why });
            return (
              <div key={i} style={s.answer}>
                <div id={`${id}-c${i}`}><strong>{c.by}</strong>: {c.say}</div>
                <div style={s.note}>{view}</div>
                <div style={s.row}>
                  {c.request && requestButton(c.request, `${id}-c${i}`)}
                  {/^https?:\/\//.test(c.url) && (
                    <a href={c.url} target="_blank" rel="noopener noreferrer" aria-describedby={`${id}-c${i}`} style={s.link}>
                      {t("comments.link")} <Icon.ExternalLink size={13} aria-hidden="true" />
                    </a>
                  )}
                  <Translate text={`${c.by}: ${c.say}\n${view}`} />
                </div>
              </div>
            );
          })}
        </section>
      )}

      <div style={s.bar}>
        {risky && (
          <ul style={s.risks}>
            {decision.open.map((r, i) => (
              <li key={i} style={s.risk}>
                <Icon.AlertTriangle size={15} aria-hidden="true" style={{ color: "var(--warn)", flex: "none", marginTop: 2 }} />
                <span>{code(r)}</span>
              </li>
            ))}
          </ul>
        )}
        {decision.fixed.length > 0 && (
          <details>
            <summary style={s.note}>{t("fixedRisks", { count: decision.fixed.length })}</summary>
            <ul style={s.list}>{decision.fixed.map((r, i) => <li key={i}>{code(r)}</li>)}</ul>
          </details>
        )}
        <Translate text={advice} />
      </div>

      {!!decision.suggest?.length && (
        <section aria-label={t("suggest.title")} style={s.bar}>
          <div style={s.row}>
            <strong style={s.label}>{t("suggest.title")}</strong>
            <span style={s.note}>{t("suggest.hint")}</span>
          </div>
          {decision.suggest.map((x, i) => (
            <div key={i} style={s.answer}>
              <strong id={`${id}-s${i}`}>{x.problem}</strong>
              <div><span style={s.note}>{t("suggest.now")}</span> {x.now}</div>
              <div><span style={s.note}>{t("suggest.after")}</span> {x.after}</div>
              <div style={s.note}>{code(x.ref)}</div>
              <div style={s.row}>
                {requestButton(x.request, `${id}-s${i}`)}
                <Translate text={[x.problem, `${t("suggest.now")} ${x.now}`, `${t("suggest.after")} ${x.after}`].join("\n")} />
              </div>
            </div>
          ))}
        </section>
      )}

      {canWrite && (
        <div style={s.bar}>
          <div style={s.row}>
            {step === "review" && (
              <Button
                kind={kind("send-review")}
                disabled={off}
                loading={pending("send-review")}
                onClick={() => send.mutate({ action: "send-review", ...target }, { onSuccess: () => setSharing(true) })}
              >
                {t("action.send-review")}
              </Button>
            )}
            {step === "waiting" && <Button icon="Copy" onClick={copyRequest}>{t("copyRequest")}</Button>}
            <Button
              kind={kind("merge")}
              icon={step === "merge" ? undefined : "Lock"}
              disabled={off || step !== "merge"}
              aria-describedby={`${id}-now`}
              loading={pending("merge")}
              onClick={() => setAsked(risks)}
            >
              {t("action.merge")}
            </Button>
            {(["finish", "recheck"] as const).map((a) => (
              <Button key={a} kind={kind(a)} disabled={off} aria-expanded={open === a} onClick={() => setOpen(open === a ? null : a)}>
                {t(`action.${a}`)}
              </Button>
            ))}
          </div>
          <div id={`${id}-now`} style={s.note}>{t(`now.${step}`)}</div>
        </div>
      )}
      {canWrite && open && form(open)}
      {pending("recheck") && <div role="status" style={s.note}>{t("rechecking")}</div>}
      {send.isError && <div role="alert" style={s.warn}>{t("failed", { message: send.error.message })}</div>}

      {sharing && <ReviewMessageModal text={request} onClose={() => setSharing(false)} />}

      {canWrite && confirming && (
        <ConfirmDeleteModal
          tone="primary"
          title={t("mergeTitle", { number })}
          body={
            // the focus is on the text, not on a button: a held Enter must not merge, and Esc is heard inside
            <div tabIndex={-1} ref={focusOnMount} style={{ ...s.bar, gap: 12, outline: "none" }}>
              <p style={{ margin: 0 }}>{t("mergeBody", { sha })}</p>
              <ul style={s.checks}>
                {check(true, t("ci"))}
                {approval && check(true, t("approvalNote.merge", { by }))}
                {check(!risky, riskLine)}
              </ul>
              {risky && <ul style={s.list}>{decision.open.map((r, i) => <li key={i}>{r}</li>)}</ul>}
              <p style={{ ...s.note, margin: 0 }}>{t("paid")}</p>
            </div>
          }
          confirmLabel={t(risky ? "mergeConfirmRisk" : "mergeConfirm")}
          cancelLabel={t("cancel")}
          pending={off}
          onConfirm={() => {
            setAsked(null);
            send.mutate({ action: "merge", ...target, acceptRisk: risky });
          }}
          onCancel={() => setAsked(null)}
        />
      )}

      {decision.recheck.length > 0 && (
        <section aria-label={t("answers")} style={s.bar}>
          <div style={s.label}>{t("answers")}</div>
          {decision.recheck.map((r, i) => (
            <div key={i} style={s.answer}>
              <strong>{r.question}</strong>
              <div>{r.answer}</div>
              {r.refs.length > 0 && <div style={s.note}>{t("refs")}: {code(r.refs.join(", "))}</div>}
              <Translate text={`${r.question}\n${r.answer}`} />
            </div>
          ))}
        </section>
      )}
    </section>
  );
}
