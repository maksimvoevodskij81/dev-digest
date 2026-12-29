"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { MasonActivity } from "@devdigest/shared/contracts/mason";
import { WorkTime } from "./WorkTime";
import { s } from "./styles";

/** Live view of a ticket: what Mason does now or waits for, and his last finished pieces of work. Nothing when he does neither. */
export function ActivityPanel({ working, activity }: { working: boolean; activity?: MasonActivity }) {
  const t = useTranslations("masonCommon.progress");
  if (!working && !activity?.waiting) return null;
  const now = working ? activity?.now : undefined;
  return (
    <section aria-label={t("title")} style={s.panel}>
      {activity?.round && <div style={s.quiet}>{t(activity.round.asked ? "roundAsked" : "roundComments", { n: activity.round.n + 1 })}</div>}
      <div style={s.line}>
        <span role="status" style={s.line}>
          {working && <span aria-hidden="true" style={s.dot} />}
          <Badge color={working ? "var(--accent-text)" : "var(--text-secondary)"} bg={working ? "var(--accent-bg)" : "var(--bg-hover)"}>{t(working ? "working" : "pause")}</Badge>
          <strong key={now?.say} style={s.label}>{working ? now?.say : activity?.waiting}</strong>
        </span>
        {now && <span style={s.quiet}>{t("thisStep")} <WorkTime workMs={0} workingSince={now.since} /></span>}
      </div>
      {!!activity?.done.length && (
        <ul style={s.done}>
          {activity.done.map((x) => (
            <li key={`${x.at}-${x.say}`}><span aria-hidden="true" style={s.check}>✓</span> {x.say} <time dateTime={x.at} style={s.quiet}>{new Date(x.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time></li>
          ))}
        </ul>
      )}
      <div style={s.quiet}>{t("nothingToDo")}</div>
    </section>
  );
}
