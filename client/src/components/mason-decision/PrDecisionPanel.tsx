"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import { MASON_PR_TEXT_MAX, type MasonPrDecision } from "@devdigest/shared/contracts/mason";
import { usePrDecisionMason } from "@/lib/hooks/mason";
import { notify } from "@/lib/toast";
import { Translate } from "@/components/translate";
import { CodeText } from "./CodeText";
import { focusOnMount } from "./helpers";
import { s } from "./styles";

const ACTIONS = ["merge", "finish", "recheck"] as const;
type Action = (typeof ACTIONS)[number];
const isAction = (a: string): a is Action => (ACTIONS as readonly string[]).includes(a);

/** A green PR: Mason's advice, and three owner choices (Merge, Finish, Recheck). Mount it with `key={decision.sha}`. */
export function PrDecisionPanel({ ticketKey, decision, blocked, canWrite }: { ticketKey: string; decision: MasonPrDecision; blocked: boolean; canWrite: boolean }) {
  const t = useTranslations("masonCommon.prDecision");
  const tc = useTranslations("masonCommon.decision");
  const send = usePrDecisionMason(ticketKey, (why) => notify.error(tc(`notStarted.${why}`, { key: ticketKey })));
  const id = useId();
  // an unknown recommendation preselects nothing: the owner chooses
  const [picked, setPicked] = useState<Action | null>(isAction(decision.recommend) ? decision.recommend : null);
  // the risks the open confirm was about: a poll can bring other ones for the same commit, then the owner is asked again
  const risks = JSON.stringify(decision.open);
  const [asked, setAsked] = useState<string | null>(null);
  const confirming = asked === risks;
  const [finish, setFinish] = useState(decision.recommend === "finish" ? decision.ask : "");
  const [recheck, setRecheck] = useState(decision.recommend === "recheck" ? decision.ask : "");

  const risky = decision.open.length > 0;
  const sha = decision.sha.slice(0, 8);
  const off = blocked || send.isPending;
  const pending = (a: Action) => send.isPending && send.variables?.action === a;
  const target = { child: decision.child, sha: decision.sha };
  const code = (text: string) => <CodeText text={text} prUrl={decision.url} sha={decision.sha} />;
  // one icon for the whole advice: the reason, what Mason would ask for, and the risks belong together
  const advice = [
    isAction(decision.recommend) && t("recommended", { action: t(`action.${decision.recommend}`) }),
    decision.why,
    decision.ask && t("askText", { ask: decision.ask }),
    risky && [t("openRisks", { count: decision.open.length }), ...decision.open.map((r) => `- ${r}`)].join("\n"),
  ].filter(Boolean).join("\n");
  const dash = (text: string) => text.trim().startsWith("-");
  const bad = (text: string) => text.trim() === "" || dash(text);

  const textRow = (a: "finish" | "recheck", value: string, set: (v: string) => void) => (
    <div style={s.bar}>
      <label htmlFor={`${id}-${a}`} style={s.label}>{t(`${a}Label`)}</label>
      <textarea
        id={`${id}-${a}`}
        style={s.field}
        rows={2}
        value={value}
        maxLength={MASON_PR_TEXT_MAX}
        disabled={off}
        aria-invalid={dash(value)}
        aria-describedby={dash(value) ? `${id}-${a}-hint` : undefined}
        onChange={(e) => set(e.target.value)}
      />
      {dash(value) && <div id={`${id}-${a}-hint`} style={s.warn}>{t("noDash")}</div>}
      <div style={s.row}>
        <Button
          kind="primary"
          disabled={off || bad(value)}
          loading={pending(a)}
          // the engine takes one line
          onClick={() => send.mutate({ action: a, ...target, text: value.trim().replace(/\s+/g, " ") })}
        >
          {t(`${a}Send`)}
        </Button>
        {a === "finish" && <span style={s.note}>{t("paid")}</span>}
      </div>
    </div>
  );

  return (
    <section aria-label={t("title", { number: decision.number })} style={{ ...s.bar, gap: 16 }}>
      <div style={{ ...s.row, justifyContent: "space-between" }}>
        <strong style={s.title}>{t("title", { number: decision.number })}</strong>
        {/^https?:\/\//.test(decision.url) && (
          <a href={decision.url} target="_blank" rel="noopener noreferrer" style={s.link}>
            {t("pr", { number: decision.number })} <Icon.ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
      </div>

      <div style={s.advice}>
        <strong>{isAction(decision.recommend) ? t("recommended", { action: t(`action.${decision.recommend}`) }) : t("unknownRecommend")}</strong>
        <div>{decision.why}</div>
      </div>

      <div style={s.bar}>
        <div style={s.label}>{risky ? t("openRisks", { count: decision.open.length }) : t("noOpenRisks")}</div>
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

      {canWrite && (
        <fieldset style={s.choices} disabled={off}>
          <legend style={{ ...s.label, padding: 0, marginBottom: 6 }}>{t("choose")}</legend>
          {ACTIONS.map((a) => (
            <label key={a} style={{ ...s.choice, ...(picked === a && s.choiceOn) }}>
              <input
                type="radio"
                name={`${id}-action`}
                checked={picked === a}
                onChange={() => {
                  setPicked(a);
                  setAsked(null);
                }}
              />
              <span style={{ minWidth: 0 }}>
                <span style={{ ...s.row, fontWeight: 600 }}>
                  {t(`action.${a}`)}
                  {decision.recommend === a && <Badge color="var(--accent-text)" bg="var(--accent-bg)">{t("badge")}</Badge>}
                </span>
                <span style={s.note}>{t(`hint.${a}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {canWrite && picked === "merge" && (
        <div style={s.bar}>
          {confirming ? (
            <div role="alert" tabIndex={-1} ref={focusOnMount} style={s.warn}>
              {t(risky ? "mergeConfirmRiskText" : "mergeConfirmText", { number: decision.number, sha })}
            </div>
          ) : (
            <div style={s.note}>{t("mergeText", { number: decision.number, sha })} {t("paid")}</div>
          )}
          <div style={s.row}>
            {confirming ? (
              // Cancel first: a double click or a held Enter must not merge.
              <>
                <Button key="cancel" onClick={() => setAsked(null)}>{t("cancel")}</Button>
                <Button
                  key="confirm"
                  kind="danger"
                  disabled={off}
                  onClick={() => {
                    setAsked(null);
                    send.mutate({ action: "merge", ...target, acceptRisk: risky });
                  }}
                >
                  {t(risky ? "mergeConfirmRisk" : "mergeConfirm", { number: decision.number, sha })}
                </Button>
              </>
            ) : (
              <Button kind={risky ? "danger" : "primary"} disabled={off} loading={pending("merge")} onClick={() => setAsked(risks)}>
                {t(risky ? "mergeRisk" : "merge")}
              </Button>
            )}
          </div>
        </div>
      )}
      {canWrite && picked === "finish" && textRow("finish", finish, setFinish)}
      {canWrite && picked === "recheck" && textRow("recheck", recheck, setRecheck)}
      {pending("recheck") && <div role="status" style={s.note}>{t("rechecking")}</div>}
      {send.isError && <div role="alert" style={s.warn}>{t("failed", { message: send.error.message })}</div>}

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
