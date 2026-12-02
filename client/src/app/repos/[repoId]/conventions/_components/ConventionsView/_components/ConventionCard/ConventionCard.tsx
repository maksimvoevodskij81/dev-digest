/* ConventionCard — one extracted convention: rule (inline-editable), category pill,
   verified evidence (GitHub link + snippet), confidence bar, Accept / Reject / Edit. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ProgressBar } from "@devdigest/ui";
import type { Convention, ConventionPatch } from "@devdigest/shared/contracts/conventions";
import { canSaveRule, confidencePct, evidenceLabel, evidenceUrl, nextStatusPatch } from "./helpers";
import { s } from "./styles";

export function ConventionCard({
  convention: c,
  repoFullName,
  branch,
  onPatch,
}: {
  convention: Convention;
  repoFullName: string | null | undefined;
  branch: string | null | undefined;
  onPatch: (patch: ConventionPatch) => void;
}) {
  const t = useTranslations("conventions");
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(c.rule);
  const accepted = c.status === "accepted";
  const rejected = c.status === "rejected";
  const label = evidenceLabel(c);
  const url = evidenceUrl(c, repoFullName, branch);
  const pct = confidencePct(c.confidence);
  const ruleId = React.useId();

  const startEdit = () => {
    setDraft(c.rule);
    setEditing(true);
  };
  const save = () => {
    onPatch({ rule: draft.trim() });
    setEditing(false);
  };

  return (
    <article style={s.card(c.status)} aria-labelledby={ruleId}>
      <div style={s.main}>
        {editing ? (
          <>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              aria-label={t("card.ruleLabel")}
              autoFocus
              style={s.ruleInput}
            />
            <div style={s.editActions}>
              <Button kind="ghost" size="sm" onClick={() => setEditing(false)}>
                {t("card.cancel")}
              </Button>
              <Button kind="primary" size="sm" onClick={save} disabled={!canSaveRule(draft, c.rule)}>
                {t("card.save")}
              </Button>
            </div>
          </>
        ) : (
          <div id={ruleId} style={s.rule}>
            {c.rule}
          </div>
        )}
        <div style={s.pillRow}>
          <Badge>{c.category}</Badge>
          {/* State is shown as its own badge; the toggle buttons keep a fixed name (WAI-ARIA). */}
          {accepted && (
            <Badge color="var(--ok)" bg="var(--ok-bg)">{t("card.accepted")}</Badge>
          )}
          {rejected && <Badge>{t("card.rejected")}</Badge>}
        </div>
        <div role="group" aria-label={t("card.evidence")} style={s.evidence}>
          <div style={s.evidenceHeader}>
            {url ? (
              <a
                className="mono"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                title={t("card.openOnGithub", { path: label })}
                style={s.evidenceLink}
              >
                {label}
              </a>
            ) : (
              <span className="mono">{label}</span>
            )}
          </div>
          <pre className="mono" style={s.snippet}>
            {c.evidence_snippet}
          </pre>
        </div>
        <div style={s.confidence}>
          <div style={s.confidenceBar}>
            <ProgressBar value={pct} color={pct >= 70 ? "var(--ok)" : "var(--accent)"} height={5} />
          </div>
          <span className="tnum" style={s.confidenceText}>
            {t("card.confidencePct", { pct })}
          </span>
        </div>
      </div>
      <div style={s.actions}>
        <Button
          size="sm"
          kind="secondary"
          icon="Check"
          aria-pressed={accepted}
          onClick={() => onPatch(nextStatusPatch(c.status, "accepted"))}
          style={accepted ? s.accepted : undefined}
        >
          {t("card.accept")}
        </Button>
        <Button
          size="sm"
          kind="ghost"
          icon="X"
          aria-pressed={rejected}
          onClick={() => onPatch(nextStatusPatch(c.status, "rejected"))}
          style={rejected ? s.rejected : undefined}
        >
          {t("card.reject")}
        </Button>
        {!editing && (
          <Button size="sm" kind="tertiary" icon="Edit" onClick={startEdit}>
            {t("card.edit")}
          </Button>
        )}
      </div>
    </article>
  );
}
