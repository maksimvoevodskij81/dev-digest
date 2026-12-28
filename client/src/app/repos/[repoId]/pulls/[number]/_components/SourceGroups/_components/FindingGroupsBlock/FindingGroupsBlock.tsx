/* FindingGroupsBlock — "Found by more than one reviewer": the same problem from 2+ agents or sources.
   Read-only: the cards below stay as they are, nothing is hidden, merged or decided here. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Icon, Markdown, SeverityBadge } from "@devdigest/ui";
import type { ReviewRecord } from "@devdigest/shared";
import { usePullFindingGroups } from "@/lib/hooks/multi-agent";
import { safeCommentUrl } from "@/lib/external-findings";
import { buildGroupRows, type GroupRow } from "./helpers";
import { s } from "./styles";

function Row({ row }: { row: GroupRow }) {
  const te = useTranslations("externalFindings");
  const [open, setOpen] = useState(false);
  const { group } = row;
  const lines = te(group.start_line === group.end_line ? "foundByMany.line" : "foundByMany.lines", {
    start: group.start_line,
    end: group.end_line,
  });
  return (
    <li style={s.row}>
      <div style={s.head}>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={te(open ? "foundByMany.collapse" : "foundByMany.expand")}
          style={s.toggle}
        >
          {open ? <Icon.ChevronDown size={12} /> : <Icon.ChevronRight size={12} />}
        </button>
        <SeverityBadge severity={row.severity} />
        <strong>{row.title.finding.title}</strong>
        <span className="mono" style={s.where}>
          {group.file} ({lines})
        </span>
      </div>
      <div style={s.names}>{te("foundByMany.reporters", { names: row.reporters.join(", ") })}</div>
      {open &&
        row.members.map(({ finding: f, reporter }) => {
          const url = safeCommentUrl(f.html_url);
          return (
            <div key={f.id} style={s.member}>
              <strong>{reporter}</strong>: {f.title}
              <Markdown>{f.rationale}</Markdown>
              {url && (
                <a href={url} target="_blank" rel="noreferrer noopener">
                  {te("openOnGithub")}
                </a>
              )}
            </div>
          );
        })}
    </li>
  );
}

export function FindingGroupsBlock({ prId, reviews }: { prId: string; reviews: ReviewRecord[] }) {
  const te = useTranslations("externalFindings");
  const { data, isError } = usePullFindingGroups(prId);
  if (isError) return <p role="alert" style={s.error}>{te("foundByMany.error")}</p>;
  const rows = buildGroupRows(data?.groups ?? [], reviews, te("foundByMany.agent"));
  if (rows.length === 0) return null;
  return (
    <section aria-label={te("foundByMany.title")}>
      <h3 style={s.heading}>{te("foundByMany.title")}</h3>
      <p style={s.hint}>{te("foundByMany.hint")}</p>
      <ul style={s.list}>
        {rows.map((row) => (
          <Row key={row.group.key} row={row} />
        ))}
      </ul>
    </section>
  );
}
