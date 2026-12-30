"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { MASON_PR_TEXT_MAX, type MasonTest, type MasonTicket } from "@devdigest/shared/contracts/mason";
import { MasonButtonsOffNote } from "@/components/mason-decision";
import { s as d } from "@/components/mason-decision/styles";
import { Translate } from "@/components/translate";
import { useMasonRuns, useTestMason } from "@/lib/hooks/mason";
import { formatWhen } from "@/lib/mason";
import { s } from "../../styles";

type Case = NonNullable<MasonTest["last"]>["cases"][number];

/** A verdict this page does not know reads as "not run": never as a pass. */
const verdictOf = (v: string) => (v === "pass" || v === "fail" ? v : "not_run");

/** The API checks of one child: the button, and what the last test found. All Mason text is plain React text. */
export function TestSection({ ticketKey, child, test, named, working, offNote }: {
  ticketKey: string;
  child: MasonTicket["children"][number];
  test: MasonTest;
  /** More than one child: the title says which one. */
  named: boolean;
  /** Mason works on the ticket now. */
  working: boolean;
  offNote: boolean;
}) {
  const t = useTranslations("masonTicket.test");
  const runs = useMasonRuns().data;
  const send = useTestMason(ticketKey);
  const id = useId();
  const [note, setNote] = useState("");
  // one job per ticket: a run or a test of any child blocks the button
  const job = runs?.jobs.find((j) => j.key === ticketKey && j.state === "running");
  const testing = job?.kind === "test" && job.child === child.id;
  const { last } = test;
  // the engine takes one line
  const text = note.trim().replace(/\s+/g, " ");
  const dash = text.startsWith("-");

  return (
    <section aria-labelledby={`${id}-title`} style={{ ...s.card, ...d.bar, gap: 10 }}>
      <h2 id={`${id}-title`} style={{ ...s.h2, margin: 0 }}>{named ? t("titleNamed", { repo: child.repo, id: child.id }) : t("title")}</h2>

      {last?.question && (
        <div style={d.advice}>
          {t("question", { question: last.question })}
          <Translate text={last.question} />
        </div>
      )}

      {!test.available && <p style={s.muted}>{test.why ?? t("notAvailable")}</p>}
      {test.available && offNote && <MasonButtonsOffNote />}
      {test.available && runs?.writesEnabled && (
        <div style={d.bar}>
          <label htmlFor={`${id}-note`} style={d.label}>{t("noteLabel")}</label>
          <textarea
            id={`${id}-note`}
            style={d.field}
            rows={2}
            value={note}
            maxLength={MASON_PR_TEXT_MAX}
            aria-invalid={dash}
            aria-describedby={dash ? `${id}-dash` : undefined}
            onChange={(e) => setNote(e.target.value)}
          />
          {dash && <div id={`${id}-dash`} style={d.warn}>{t("noDash")}</div>}
          <div style={d.row}>
            <Button
              kind="primary"
              disabled={!!job || working || dash || send.isPending}
              loading={send.isPending}
              aria-describedby={`${id}-safety`}
              onClick={() => send.mutate({ child: child.id, ...(text && { note: text }) })}
            >
              {t(last ? "again" : "button")}
            </Button>
          </div>
          <div id={`${id}-safety`} style={d.note}>{t("safety")}</div>
        </div>
      )}

      {testing && <div role="status" style={d.note}>{t("running")}</div>}
      {send.isError && <div role="alert" style={d.warn}>{t("failed", { message: send.error.message })}</div>}

      {last && <Result last={last} />}
    </section>
  );
}

function Result({ last }: { last: NonNullable<MasonTest["last"]> }) {
  const t = useTranslations("masonTicket.test");
  const passed = last.cases.filter((c) => c.verdict === "pass").length;
  const words = [...last.cases.flatMap((c) => [c.title, c.why]), ...last.cannotTest.map((x) => x.why)].filter(Boolean).join("\n");
  return (
    <div style={d.bar}>
      <div style={d.row}>
        <strong>{t("summary", { passed, total: last.cases.length })}</strong>
        <span style={d.note}>{formatWhen(last.at)}</span>
      </div>

      <ul aria-label={t("cases")} style={d.risks}>
        {last.cases.map((c, i) => <CaseRow key={i} item={c} />)}
      </ul>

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

function CaseRow({ item }: { item: Case }) {
  const t = useTranslations("masonTicket.test");
  const verdict = verdictOf(item.verdict);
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
