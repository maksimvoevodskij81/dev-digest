"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { MASON_PR_TEXT_MAX, type MasonPrDecision } from "@devdigest/shared/contracts/mason";
import { usePrDecisionMason } from "@/lib/hooks/mason";
import { notify } from "@/lib/toast";
import { s } from "./styles";

type Action = "merge" | "finish" | "recheck";

/** A green PR: Mason's advice, and three owner choices (Merge, Finish, Recheck). Mount it with `key={decision.sha}`. */
export function PrDecisionPanel({ ticketKey, decision, blocked, canWrite }: { ticketKey: string; decision: MasonPrDecision; blocked: boolean; canWrite: boolean }) {
  const t = useTranslations("masonCommon.prDecision");
  const tc = useTranslations("masonCommon.decision");
  const send = usePrDecisionMason(ticketKey, (why) => notify.error(tc(`notStarted.${why}`, { key: ticketKey })));
  const id = useId();
  const [confirming, setConfirming] = useState(false);
  const [finish, setFinish] = useState(decision.recommend === "finish" ? decision.ask : "");
  const [recheck, setRecheck] = useState(decision.recommend === "recheck" ? decision.ask : "");

  const risky = decision.open.length > 0;
  const sha = decision.sha.slice(0, 8);
  const off = blocked || send.isPending;
  const kind = (a: Action) => (decision.recommend === a ? "primary" : "secondary");
  const pending = (a: Action) => send.isPending && send.variables?.action === a;
  const target = { child: decision.child, sha: decision.sha };
  const dash = (text: string) => text.trim().startsWith("-");
  const bad = (text: string) => text.trim() === "" || dash(text);
  const known = decision.recommend === "merge" || decision.recommend === "finish" || decision.recommend === "recheck";

  const textRow = (a: "finish" | "recheck", value: string, set: (v: string) => void) => (
    <div style={s.bar}>
      <label htmlFor={`${id}-${a}`} style={s.note}>{t(`${a}Label`)}</label>
      <div style={s.row}>
        <input
          id={`${id}-${a}`}
          style={s.field}
          value={value}
          maxLength={MASON_PR_TEXT_MAX}
          disabled={off}
          aria-invalid={dash(value)}
          aria-describedby={dash(value) ? `${id}-${a}-hint` : undefined}
          onChange={(e) => set(e.target.value)}
        />
        <Button
          size="sm"
          kind={kind(a)}
          disabled={off || bad(value)}
          loading={pending(a)}
          onClick={() => send.mutate({ action: a, ...target, text: value.trim() })}
        >
          {t(`${a}Send`)}
        </Button>
      </div>
      {dash(value) && <div id={`${id}-${a}-hint`} style={s.warn}>{t("noDash")}</div>}
    </div>
  );

  return (
    <section aria-label={t("title")} style={{ ...s.job, gap: 10 }}>
      <div>
        <strong>{known ? t("recommended", { action: t(`action.${decision.recommend as Action}`) }) : t("unknownRecommend")}</strong>
        <div style={s.note}>{decision.why}</div>
      </div>
      {/^https?:\/\//.test(decision.url) && (
        <a href={decision.url} target="_blank" rel="noopener noreferrer" style={{ ...s.note, textDecoration: "underline" }}>{t("pr", { number: decision.number })}</a>
      )}
      <div style={s.note}>{risky ? t("openRisks") : t("noOpenRisks")}</div>
      {risky && <ul style={s.list}>{decision.open.map((r, i) => <li key={i}>{r}</li>)}</ul>}
      {decision.fixed.length > 0 && (
        <details>
          <summary style={s.note}>{t("fixedRisks", { count: decision.fixed.length })}</summary>
          <ul style={s.list}>{decision.fixed.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </details>
      )}
      {canWrite && (
        <>
          <div style={s.note}>{t("paid")}</div>
          {confirming && (
            <div role="alert" tabIndex={-1} ref={(el) => el?.focus()} style={s.warn}>
              {t(risky ? "mergeConfirmRiskText" : "mergeConfirmText", { number: decision.number, sha })}
            </div>
          )}
          <div style={s.row}>
            {confirming ? (
              // Cancel first: a double click or a held Enter must not merge.
              <>
                <Button key="cancel" size="sm" onClick={() => setConfirming(false)}>{t("cancel")}</Button>
                <Button
                  key="confirm"
                  size="sm"
                  kind="danger"
                  disabled={off}
                  onClick={() => {
                    setConfirming(false);
                    send.mutate({ action: "merge", ...target, acceptRisk: risky });
                  }}
                >
                  {t(risky ? "mergeConfirmRisk" : "mergeConfirm", { number: decision.number, sha })}
                </Button>
              </>
            ) : (
              <Button size="sm" kind={kind("merge")} disabled={off} loading={pending("merge")} onClick={() => setConfirming(true)}>
                {t(risky ? "mergeRisk" : "merge")}
              </Button>
            )}
          </div>
        </>
      )}
      {canWrite && textRow("finish", finish, setFinish)}
      {canWrite && textRow("recheck", recheck, setRecheck)}
      {pending("recheck") && <div role="status" style={s.note}>{t("rechecking")}</div>}
      {send.isError && <div role="alert" style={s.warn}>{t("failed", { message: send.error.message })}</div>}
      {decision.recheck.length > 0 && (
        <section aria-label={t("answers")} style={s.bar}>
          <div style={s.note}>{t("answers")}</div>
          {decision.recheck.map((r, i) => (
            <div key={i} style={s.bar}>
              <strong>{r.question}</strong>
              <div>{r.answer}</div>
              {r.refs.length > 0 && <div style={s.note}>{t("refs")}: {r.refs.join(", ")}</div>}
            </div>
          ))}
        </section>
      )}
    </section>
  );
}
