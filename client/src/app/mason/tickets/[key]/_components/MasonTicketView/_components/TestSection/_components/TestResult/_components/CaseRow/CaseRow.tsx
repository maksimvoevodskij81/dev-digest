"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { MasonTest } from "@devdigest/shared/contracts/mason";
import { s as d } from "@/components/mason-decision/styles";
import { s } from "../../../../../../styles";
import { shotUrl } from "./helpers";

type Case = NonNullable<MasonTest["last"]>["cases"][number];

/** A verdict this page does not know reads as "not run": never as a pass. */
const verdictOf = (v: string) => (v === "pass" || v === "fail" ? v : "not_run");

export function CaseRow({ item, ticketKey, child, at }: { item: Case; ticketKey: string; child: string; at: string }) {
  const t = useTranslations("masonTicket.test");
  const verdict = verdictOf(item.verdict);
  const shot = shotUrl(ticketKey, child, item.screenshot, at);
  return (
    <li style={d.answer}>
      <div style={d.check}>
        {verdict === "pass" && <Icon.CheckCircle size={15} aria-hidden="true" style={{ color: "var(--ok)", flex: "none" }} />}
        {verdict === "fail" && <Icon.XCircle size={15} aria-hidden="true" style={{ color: "var(--crit)", flex: "none" }} />}
        {verdict === "not_run" && <span aria-hidden="true" style={{ width: 15, textAlign: "center", color: "var(--text-secondary)" }}>–</span>}
        <strong>{t(`verdict.${verdict}`)}</strong>
        <span>{item.ac ? `${item.title} (${item.ac})` : item.title}</span>
      </div>
      {item.why && <div style={d.note}>{item.why}</div>}
      {shot && <Shot key={shot} url={shot} title={item.title} />}
      {item.steps.length > 0 && (
        <details>
          <summary style={s.summary}>{t("steps")}</summary>
          <ol style={{ ...d.list, gap: 10, paddingTop: 6 }}>
            {item.steps.map((step, i) => (
              <li key={i}>
                <code>{step.request}</code>
                {step.body && <div>{t("sent")} <code>{step.body}</code></div>}
                <div>{t("expected")} {step.expected}</div>
                <div>{t("got")} {step.status ?? t("noAnswer")}{step.ms !== undefined && ` · ${step.ms} ms`}</div>
                {step.answer && <pre style={d.tail}>{step.answer}</pre>}
                {!step.ok && <div style={d.warn}>{t("stepFailed")}</div>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </li>
  );
}

function Shot({ url, title }: { url: string; title: string }) {
  const t = useTranslations("masonTicket.test");
  const [broken, setBroken] = useState(false);
  if (broken) return <div style={d.note}>{t("noShot")}</div>;
  return (
    <a href={url} target="_blank" rel="noreferrer" style={{ alignSelf: "flex-start", maxWidth: "100%" }}>
      <img
        src={url}
        alt={t("shot", { title })}
        loading="lazy"
        onError={() => setBroken(true)}
        style={{ display: "block", maxWidth: "100%", maxHeight: 240, border: "1px solid var(--border)", borderRadius: 6 }}
      />
    </a>
  );
}
