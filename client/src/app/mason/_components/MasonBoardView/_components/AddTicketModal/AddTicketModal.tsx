"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { MasonClosedTicket } from "@devdigest/shared/contracts/mason";
import { Button, Modal, Skeleton } from "@devdigest/ui";
import { focusOnMount, useMasonLabel } from "@/components/mason-decision";
import { ApiError } from "@/lib/api";
import { useMasonPeek, useMasonTicketAction } from "@/lib/hooks/mason";
import { parseTicketKey } from "@/lib/mason";
import { s } from "./styles";

const LOOKUP_DELAY_MS = 400;

interface Props {
  closed: MasonClosedTicket[];
  onClose: () => void;
  onStarted: () => void;
  /** The parent asks the question: a dialog inside this form would share its Enter and Esc. */
  onStartOver: (key: string) => void;
}

/** Paste a key or a link, see the Jira title, then start. The title is the check: a wrong key would cost a real run. */
export function AddTicketModal({ closed, onClose, onStarted, onStartOver }: Props) {
  const t = useTranslations("masonBoard.add");
  const stage = useMasonLabel("stage");
  const [text, setText] = React.useState("");
  const [asked, setAsked] = React.useState<string | null>(null);
  const key = parseTicketKey(text);
  React.useEffect(() => {
    const timer = setTimeout(() => setAsked(key), LOOKUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [key]);

  const peek = useMasonPeek(asked);
  const start = useMasonTicketAction();
  const found = key !== null && key === asked && !peek.isFetching && !peek.isError ? peek.data : undefined;
  const missing = key === asked && !peek.isFetching && peek.isError;
  const place = found?.board ?? null;
  const inArchive = place === "closed";
  const archived = inArchive ? closed.find((x) => x.key === key) : undefined;
  const canStart = found !== undefined && (place === null || inArchive);
  const close = start.isPending ? undefined : onClose;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canStart || start.isPending) return;
    start.mutate({ key: found.key, action: inArchive ? "continue" : "start" }, {
      onSuccess: () => {
        onClose();
        onStarted();
      },
    });
  };

  return (
    <form onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && close?.()}>
      <Modal
        width={520}
        title={t("title")}
        onClose={close}
        footer={
          <div style={s.footer}>
            <Button type="button" onClick={onClose} disabled={start.isPending}>{t("cancel")}</Button>
            {archived?.canRestart && (
              <Button type="button" icon="RefreshCw" onClick={() => onStartOver(archived.key)} disabled={start.isPending}>{t("startOver")}</Button>
            )}
            <Button type="submit" kind="primary" disabled={!canStart} loading={start.isPending}>{t(inArchive ? "continue" : "start")}</Button>
          </div>
        }
      >
        <div style={s.body}>
          <label htmlFor="mason-add-key" style={s.label}>{t("label")}</label>
          <input
            id="mason-add-key"
            ref={focusOnMount}
            style={s.input}
            value={text}
            placeholder={t("placeholder")}
            autoComplete="off"
            readOnly={start.isPending}
            onChange={(e) => {
              setText(e.target.value);
              start.reset();
            }}
          />
          {text.trim() !== "" && key === null && <p style={s.hint}>{t("noKey")}</p>}
          <div aria-live="polite">
            {key !== null && !found && !missing && <div role="status" aria-label={t("looking")}><Skeleton height={64} /></div>}
            {missing && (
              <p style={s.error}>
                {peek.error instanceof ApiError && peek.error.status === 404 ? t("notFound", { key }) : t("failed", { message: peek.error?.message ?? "" })}
              </p>
            )}
            {found && (
              <div style={s.card}>
                <span style={s.hint}>{found.key} · {found.type} · {found.status}</span>
                <span style={s.title}>{found.title}</span>
                {place !== null && (
                  <span style={s.hint}>
                    {t.has(`place.${place}`) ? t(`place.${place}`) : t("place.active")}{" "}
                    {place !== "old-flow" && <Link href={`/mason/tickets/${found.key}`} style={s.link}>{t("open")}</Link>}
                  </span>
                )}
                {archived && (
                  <span style={s.hint}>
                    {t("stoppedAt", { stage: stage(archived.stage), date: new Date(archived.at).toLocaleDateString("en-US", { dateStyle: "medium" }) })}{" "}
                    {t(archived.canRestart ? "choose" : "noStartOver")}
                  </span>
                )}
              </div>
            )}
          </div>
          {canStart && <p style={s.hint}>{t("cost")}</p>}
          {start.isError && <p role="alert" style={s.error}>{t("failed", { message: start.error.message })}</p>}
        </div>
      </Modal>
    </form>
  );
}
