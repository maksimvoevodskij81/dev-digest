"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { MasonEpicBoard } from "@devdigest/shared/contracts/mason";
import { safeCommentUrl } from "@/lib/external-findings";
import { formatUsd, formatWhen, jiraIssueUrl } from "@/lib/mason";
import { s } from "./styles";

type Card = MasonEpicBoard["cards"][number];

const PR_STATES = ["open", "merged", "closed"];
const CI_STATES = ["green", "red", "pending", "no_ci"];

/* One ticket. Every text from Jira or a PR is plain React text; links only through jiraIssueUrl and safeCommentUrl. */
export function EpicCard({ card, jiraBase }: { card: Card; jiraBase: string | null }) {
  const t = useTranslations("masonEpic");
  const jira = jiraIssueUrl(jiraBase, card.key);
  // A ticket Mason has a state for has a stage; the others have no Mason page yet.
  const started = card.stage !== null;
  const done = card.children.filter((c) => c.status === "done").length;
  const prs = card.children.flatMap((c) => (c.pr ? [{ repo: c.repo, id: c.id, pr: c.pr }] : []));
  const why = t.has(`why.${card.why}`) ? t(`why.${card.why}`) : t("why.unknown", { why: card.why });
  const facts = [
    card.type && t("card.type", { type: card.type }),
    card.repos.length ? t("card.repos", { repos: card.repos.join(", ") }) : t("card.noRepos"),
  ].filter(Boolean);
  const progress = [
    card.stage && t("card.stage", { stage: card.stage }),
    card.children.length > 0 && t("card.childrenDone", { done, all: card.children.length }),
  ].filter(Boolean);

  return (
    <article style={s.card} aria-labelledby={`epic-card-${card.key}`}>
      <div style={s.head}>
        <h3 id={`epic-card-${card.key}`} style={s.title}>{card.key}</h3>
        {started && (
          <Link href={`/mason/tickets/${encodeURIComponent(card.key)}`} aria-label={t("card.masonLabel", { key: card.key })}>
            {t("card.mason")}
          </Link>
        )}
        {jira && (
          <a href={jira} target="_blank" rel="noopener noreferrer" aria-label={t("jira", { key: card.key })}>
            {t("card.jira")}
          </a>
        )}
      </div>
      <p style={s.strong}>{card.title}</p>
      <p style={s.line}>{facts.join(" · ")}</p>

      <p style={s.strong}>{t("card.state", { text: why })}</p>
      {card.running && <p style={s.line}>{t("card.running")}</p>}
      {card.text && <p style={s.line}>{t("card.reason", { text: card.text })}</p>}
      {!card.inPlan && <p style={s.line}>{t("card.notInPlan")}</p>}
      {card.flags.filter((f) => f !== card.why).map((f) => (
        <p key={f} style={s.line}>{f === "split" ? t("card.split") : t("card.flag", { flag: f })}</p>
      ))}
      {card.problems.length > 0 && <p style={s.line}>{t("card.problems", { list: card.problems.join(", ") })}</p>}

      {card.waitsFor.length > 0 && (
        <>
          <p style={s.label}>{t("card.waits")}</p>
          <ul style={s.list}>
            {card.waitsFor.map((w, i) => (
              <li key={`${w.kind}-${w.key ?? w.id ?? i}`}>
                {w.kind === "ticket" && w.key
                  ? t(w.type === "contract" ? "card.waitContract" : "card.waitTicket", {
                      key: w.key,
                      type: w.type ?? "?",
                      state: w.state && t.has(`waitState.${w.state}`) ? t(`waitState.${w.state}`) : (w.state ?? "?"),
                    })
                  : t("card.waitQuestion", { text: w.text ?? w.id ?? "?" })}
              </li>
            ))}
          </ul>
        </>
      )}

      {card.items.length > 0 && (
        <>
          <p style={s.label}>{t("card.items")}</p>
          <ul style={s.list}>
            {card.items.map((i) => (
              <li key={i.id}>{t("card.itemKind", { kind: i.kind, title: i.title })}</li>
            ))}
          </ul>
        </>
      )}

      {progress.length > 0 && <p style={s.line}>{progress.join(" · ")}</p>}

      {prs.length > 0 && (
        <>
          <p style={s.label}>{t("card.prs")}</p>
          <ul style={s.list}>
            {prs.map(({ repo, id, pr }) => {
              const href = safeCommentUrl(pr.url);
              const label = t(href ? "card.pr" : "card.prNoLink", { number: pr.number, repo });
              const state = t(`card.prState.${pr.state && PR_STATES.includes(pr.state) ? pr.state : "unknown"}`);
              const ci = t(`card.ci.${pr.ci && CI_STATES.includes(pr.ci) ? pr.ci : "unknown"}`);
              const stateRead = pr.asOf ? `, ${t("card.read", { time: formatWhen(pr.asOf) })}` : "";
              const ciRead = pr.ci ? `, ${pr.ciAsOf ? t("card.read", { time: formatWhen(pr.ciAsOf) }) : t("card.readNoTime")}` : "";
              return (
                <li key={id}>
                  {href ? <a href={href} target="_blank" rel="noopener noreferrer">{label}</a> : label}
                  {`: ${state}${stateRead}; ${ci}${ciRead}`}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <p style={s.line}>
        {card.jiraStatus
          ? card.jiraStatus.asOf
            ? t("card.jiraStatus", { value: card.jiraStatus.value, time: formatWhen(card.jiraStatus.asOf) })
            : t("card.jiraStatusNoTime", { value: card.jiraStatus.value })
          : t("card.jiraStatusUnknown")}
      </p>
      <p style={s.line}>{t("card.cost", { cost: card.costUsd === null ? t("card.costUnknown") : formatUsd(card.costUsd) })}</p>

      {card.comments ? (
        <details>
          <summary style={s.summary}>
            {t("comments.summary", {
              count: card.comments.total,
              time: card.comments.asOf ? formatWhen(card.comments.asOf) : t("comments.timeUnknown"),
            })}
          </summary>
          {card.comments.latest.length === 0 && <p style={s.line}>{t("comments.empty")}</p>}
          {card.comments.latest.map((c, i) => (
            <div key={i} style={s.comment}>
              <p style={s.commentHead}>
                {[c.author ?? t("comments.noAuthor"), c.automatic && t("comments.automatic"), c.at && formatWhen(c.at)]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p style={s.commentText}>{c.cut ? `${c.text} ${t("comments.cut")}` : c.text}</p>
            </div>
          ))}
        </details>
      ) : (
        <p style={s.line}>{t("comments.none")}</p>
      )}
    </article>
  );
}
