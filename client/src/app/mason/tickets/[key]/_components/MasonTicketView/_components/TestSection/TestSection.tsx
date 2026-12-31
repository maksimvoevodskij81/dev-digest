"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { MASON_PR_TEXT_MAX, type MasonTest, type MasonTicket } from "@devdigest/shared/contracts/mason";
import { MasonButtonsOffNote } from "@/components/mason-decision";
import { s as d } from "@/components/mason-decision/styles";
import { Translate } from "@/components/translate";
import { useMasonRuns, useTestMason } from "@/lib/hooks/mason";
import { s } from "../../styles";
import { TestResult } from "./_components/TestResult";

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

      {last && <TestResult ticketKey={ticketKey} child={child.id} last={last} />}
    </section>
  );
}
