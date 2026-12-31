"use client";

import { useTranslations } from "next-intl";
import type { MasonTest } from "@devdigest/shared/contracts/mason";
import { s as d } from "@/components/mason-decision/styles";
import { Translate } from "@/components/translate";
import { formatWhen } from "@/lib/mason";
import { s } from "../../../../styles";
import { CaseRow } from "./_components/CaseRow";

/** What the last test found. */
export function TestResult({ ticketKey, child, last }: { ticketKey: string; child: string; last: NonNullable<MasonTest["last"]> }) {
  const t = useTranslations("masonTicket.test");
  const passed = last.cases.filter((c) => c.verdict === "pass").length;
  const writes = last.writes ?? [];
  const stopped = writes.filter((w) => !w.allowed).length;
  const words = [...last.cases.flatMap((c) => [c.title, c.why]), ...last.cannotTest.map((x) => x.why), ...writes.map((w) => w.why)].filter(Boolean).join("\n");
  return (
    <div style={d.bar}>
      <div style={d.row}>
        <strong>{t("summary", { passed, total: last.cases.length })}</strong>
        <span style={d.note}>{formatWhen(last.at)}</span>
      </div>

      <ul aria-label={t("cases")} style={d.risks}>
        {last.cases.map((c, i) => <CaseRow key={i} item={c} ticketKey={ticketKey} child={child} at={last.at} />)}
      </ul>

      {writes.length > 0 && (
        <details open={stopped > 0}>
          <summary style={s.summary}>{t("changes", { saved: writes.length - stopped, stopped })}</summary>
          <ul style={{ ...d.risks, paddingTop: 6 }}>
            {writes.map((w, i) => (
              <li key={i} style={d.answer}>
                <div style={d.check}>
                  <strong>{t(w.allowed ? "saved" : "stopped")}</strong>
                  <code>{w.request}</code>
                </div>
                {w.body && <div>{t("sent")} <code>{w.body}</code></div>}
                {w.why && <div style={d.note}>{w.why}</div>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {last.cannotTest.length > 0 && (
        <>
          <strong style={d.label}>{t("notChecked")}</strong>
          <ul style={d.list}>
            {last.cannotTest.map((x, i) => <li key={i}>{x.ac && `${x.ac}: `}{x.why}</li>)}
          </ul>
        </>
      )}
      <Translate text={words} />
    </div>
  );
}
