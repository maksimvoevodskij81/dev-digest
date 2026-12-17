"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, Icon, Markdown, SeverityBadge } from "@devdigest/ui";
import type { FindingGroup, GroupVerdict, MultiRunRun } from "@devdigest/shared/contracts/multi-agent";
import { cellTextKey, finishedCount, visibleGroups } from "./helpers";

function VerdictCell({ v }: { v: GroupVerdict }) {
  const t = useTranslations("multiAgentDisagree");
  const name = v.agent_name ?? t("deletedAgent");
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
      <span style={{ color: "var(--text-secondary)" }}>{name}:</span>
      {v.verdict === "flagged" && v.max_severity ? (
        <SeverityBadge severity={v.max_severity} count={v.count > 1 ? v.count : undefined} />
      ) : (
        <span>{t(cellTextKey(v))}</span>
      )}
    </div>
  );
}

function GroupRow({ group }: { group: FindingGroup }) {
  const t = useTranslations("multiAgentDisagree");
  const [open, setOpen] = useState(false);
  const lines = t(group.start_line === group.end_line ? "line" : "lines", { start: group.start_line, end: group.end_line });
  return (
    <li style={{ borderTop: "1px solid var(--border)", padding: "8px 0" }}>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        style={{ background: "none", border: 0, padding: 0, color: "inherit", font: "inherit", cursor: "pointer", display: "flex", gap: 8, alignItems: "center" }}
      >
        {open ? <Icon.ChevronDown size={12} /> : <Icon.ChevronRight size={12} />}
        <span className="mono" style={{ fontSize: 13 }}>
          {group.file} ({lines})
        </span>
        {group.is_conflict && (
          <span style={{ display: "inline-flex", gap: 4, alignItems: "center", fontSize: 12, color: "var(--warn)" }}>
            <Icon.AlertTriangle size={12} />
            {t("conflict")}
          </span>
        )}
      </button>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 6 }}>
        {group.verdicts.map((v, i) => (
          <VerdictCell key={v.agent_id ?? i} v={v} />
        ))}
      </div>
      {open &&
        group.members.map(({ attribution: a, finding: f }) => (
          <div key={a.finding_id} style={{ marginTop: 8, paddingLeft: 12 }}>
            <strong>{a.agent_name ?? t("deletedAgent")}</strong>: {f.title}
            <Markdown>{f.rationale}</Markdown>
          </div>
        ))}
    </li>
  );
}

export function DisagreeBlock({ groups, runs }: { groups: FindingGroup[]; runs: MultiRunRun[] }) {
  const t = useTranslations("multiAgentDisagree");
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const shown = visibleGroups(groups, onlyConflicts);

  let body;
  if (finishedCount(runs) < 2) body = <p>{t("needTwo")}</p>;
  else if (shown.length === 0) body = <p>{t("noConflicts")}</p>;
  else
    body = (
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {shown.map((g) => (
          <GroupRow key={g.key} group={g} />
        ))}
      </ul>
    );

  return (
    <Card>
      <section aria-label={t("title")}>
        <h2 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 600 }}>{t("title")}</h2>
        {finishedCount(runs) >= 2 && (
          <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13, marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={onlyConflicts}
              onChange={(e) => setOnlyConflicts(e.target.checked)}
            />
            {t("onlyConflicts")}
          </label>
        )}
        {body}
      </section>
    </Card>
  );
}
