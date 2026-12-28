/* Discussion — every comment GitHub has on the PR, read live and sorted by fixed rules (no model):
   threads that still need a look, texts outside the threads, and closed threads (folded).
   When something could not be loaded it says so in red instead of looking complete. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, SectionLabel } from "@devdigest/ui";
import type { DiscussionComment, DiscussionThread } from "@devdigest/shared/contracts/pr-discussion.js";
import { usePrDiscussion } from "@/lib/hooks/external-findings";
import { safeCommentUrl } from "@/lib/external-findings";
import { WhatMatters } from "./_components/WhatMatters";
import { preview, splitThreads } from "./helpers";
import { s } from "./styles";

function CommentText({ c, label }: { c: DiscussionComment; label?: string }) {
  const t = useTranslations("externalFindings");
  const [open, setOpen] = React.useState(false);
  const { text, hidden } = preview(c);
  const url = safeCommentUrl(c.html_url);
  return (
    <div>
      <div style={s.row}>
        <span style={s.author}>{c.author}</span>
        {label && <span style={s.chip}>{label}</span>}
        {c.is_draft && <span style={s.chip}>{t("discussion.draft")}</span>}
        {c.created_at && <span>{new Date(c.created_at).toLocaleString()}</span>}
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" style={s.link}>
            {t("openOnGithub")}
          </a>
        )}
      </div>
      {/* Foreign text: plain text only, never markdown or HTML. */}
      <div style={s.text}>{open ? c.body : text}</div>
      {hidden > 0 && (
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={s.more}>
          {open ? t("discussion.showLess") : t("discussion.showRest", { count: hidden })}
        </button>
      )}
    </div>
  );
}

function ThreadCard({ thread }: { thread: DiscussionThread }) {
  const t = useTranslations("externalFindings");
  return (
    <article style={s.card(thread.status !== "closed")}>
      <div style={s.row}>
        <span style={s.chip}>{t(`discussion.status.${thread.status}`)}</span>
        <span className="mono" style={s.path}>
          {thread.path}
          {thread.line != null && `:${thread.line}`}
        </span>
        {thread.is_outdated && <span style={s.chip}>{t("discussion.codeChanged")}</span>}
        {thread.resolved_by && <span>{t("discussion.closedBy", { author: thread.resolved_by })}</span>}
      </div>
      {thread.comments.map((c) => (
        <CommentText key={c.id} c={c} />
      ))}
    </article>
  );
}

export function Discussion({ prId }: { prId: string }) {
  const t = useTranslations("externalFindings");
  const { data, isError, error, isFetching, fetchStatus, refetch } = usePrDiscussion(prId);
  const { attention, closed } = splitThreads(data?.threads ?? []);
  const blocked = data?.changes_requested_by ?? [];
  // A merged or closed PR has nothing left to decide: everything is folded, with a count of what stayed unclear.
  const ended = !!data && data.pr_state !== "open";
  const folded = ended ? [...attention, ...closed] : closed;
  const notes = data?.notes.map((n) => (
    <article key={n.id} style={s.card(false)}>
      <CommentText
        c={n}
        label={
          n.review_state && t.has(`discussion.reviewState.${n.review_state}`)
            ? t(`discussion.reviewState.${n.review_state}`)
            : t(`discussion.kind.${n.kind}`)
        }
      />
    </article>
  ));

  // Short form only for a clean, empty read; a failed or incomplete read always gets the full form.
  const quiet =
    !!data && !isError && data.complete && !ended && blocked.length === 0 && data.loaded === 0 && data.threads.length === 0 && data.notes.length === 0;
  const refresh = (
    <Button size="sm" icon="RefreshCw" loading={isFetching} disabled={isFetching} onClick={() => refetch()}>
      {t("discussion.refresh")}
    </Button>
  );

  if (quiet) {
    return (
      <section style={s.root} aria-label={t("discussion.title")}>
        <SectionLabel
          icon="AlertOctagon"
          right={
            <div style={s.quietRight}>
              <span style={s.status} role="status">
                {t("discussion.quiet", { time: new Date(data.fetched_at).toLocaleString() })}
                {data.approved_by.length > 0 && ` · ${t("discussion.approvedBy", { authors: data.approved_by.join(", ") })}`}
              </span>
              {refresh}
            </div>
          }
        >
          {t("discussion.title")}
        </SectionLabel>
      </section>
    );
  }

  return (
    <section style={s.root} aria-label={t("discussion.title")}>
      <SectionLabel
        icon="AlertOctagon"
        right={refresh}
      >
        {t("discussion.title")}
      </SectionLabel>

      {isError && (
        <div role="alert" style={s.alert}>
          {t("discussion.failed", { reason: error.message })}
        </div>
      )}
      {data && !data.complete && (
        <div role="alert" style={s.alert}>
          {t("discussion.incomplete", { loaded: data.loaded, expected: data.expected })}
        </div>
      )}
      {blocked.length > 0 && (
        <div role={ended ? undefined : "alert"} style={ended ? s.status : s.alert}>
          {t("discussion.changesRequested", { authors: blocked.join(", ") })}
        </div>
      )}
      {!data && !isError && <div style={s.status}>{t("discussion.loading")}</div>}

      {data && (
        <>
          <div style={s.status} role="status">
            {data.complete && !isError && fetchStatus === "idle" && t("discussion.allLoaded", { count: data.loaded })}{" "}
            {t("discussion.readAt", { time: new Date(data.fetched_at).toLocaleString() })}
            {data.approved_by.length > 0 && ` · ${t("discussion.approvedBy", { authors: data.approved_by.join(", ") })}`}
          </div>

          {data.loaded > 0 && <WhatMatters prId={prId} fingerprint={data.fingerprint} />}

          {ended ? (
            <div style={s.hint}>{t(`discussion.ended.${data.pr_state}`)}</div>
          ) : (
            <section style={s.section} aria-label={t("discussion.attention")}>
              <h3 style={s.heading}>
                {t("discussion.attention")} ({attention.length})
              </h3>
              {attention.length === 0
                ? data.complete && <div style={s.hint}>{t("discussion.attentionEmpty")}</div>
                : attention.map((th) => <ThreadCard key={th.id} thread={th} />)}
            </section>
          )}

          {data.notes.length > 0 &&
            (ended ? (
              <details>
                <summary style={s.summary}>
                  {t("discussion.notes")} ({data.notes.length})
                </summary>
                <div style={s.foldedList}>{notes}</div>
              </details>
            ) : (
              <section style={s.section} aria-label={t("discussion.notes")}>
                <h3 style={s.heading}>
                  {t("discussion.notes")} ({data.notes.length})
                </h3>
                <div style={s.hint}>{t("discussion.notesHint")}</div>
                {notes}
              </section>
            ))}

          {folded.length > 0 && (
            <details>
              <summary style={s.summary}>
                {t(ended ? "discussion.threads" : "discussion.closed")} ({folded.length})
                {ended && attention.length > 0 && ` · ${t("discussion.unclear", { count: attention.length })}`}
              </summary>
              <div style={s.foldedList}>
                {!ended && <div style={s.hint}>{t("discussion.closedHint")}</div>}
                {folded.map((th) => (
                  <ThreadCard key={th.id} thread={th} />
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
