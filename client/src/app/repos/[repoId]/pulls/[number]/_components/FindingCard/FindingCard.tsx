/* FindingCard — ported from findings.jsx (createElement → TSX).
   Severity icon+label, category, file:line, confidence, markdown rationale +
   suggestion, accept/dismiss actions. Accept/dismiss reflect persisted
   timestamps. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  Icon,
  SeverityBadge,
  CategoryTag,
  MonoLink,
  ConfidenceNum,
  Button,
  Markdown,
  type Severity,
  type Category,
} from "@devdigest/ui";
import type { FindingRecord, FindingActionKind } from "@devdigest/shared";
import type { FindingLinks } from "@devdigest/shared/contracts/external-findings.js";
import { SEV_COLOR, SEV_COLOR_FALLBACK } from "./constants";
import { lineLabel, activeFlags } from "./helpers";
import { TurnIntoEvalButton } from "@/components/turn-into-eval-button";
import { AddToSkillButton } from "./_components/AddToSkillButton";
import { isExternal, safeCommentUrl, sourceOf } from "@/lib/external-findings";
import { githubBlobUrl } from "../../../../../../../lib/github-urls";
import { s } from "./styles";

export function FindingCard({
  f,
  focused,
  defaultExpanded,
  onAction,
  pending,
  repoFullName,
  headSha,
  links,
}: {
  f: FindingRecord;
  focused?: boolean;
  defaultExpanded?: boolean;
  onAction?: (action: FindingActionKind, reply?: string) => void;
  pending?: boolean;
  repoFullName?: string | null;
  headSha?: string | null;
  /** What was already made from this finding (eval case / skill note). */
  links?: FindingLinks;
}) {
  const t = useTranslations("prReview");
  const te = useTranslations("externalFindings");
  const external = isExternal(f);
  const source = sourceOf(f);
  const sourceName = te.has(`groups.${source}`) ? te(`groups.${source}`) : source;
  const commentUrl = external ? safeCommentUrl(f.html_url) : null;
  const flags = external ? activeFlags(f.flags) : [];
  const [expanded, setExpanded] = React.useState(defaultExpanded ?? false);
  const sevColor = SEV_COLOR[f.severity] ?? SEV_COLOR_FALLBACK;
  const fileHref =
    repoFullName && headSha
      ? githubBlobUrl(repoFullName, headSha, f.file, f.start_line, f.end_line)
      : undefined;
  const accepted = !!f.accepted_at;
  const dismissed = !!f.dismissed_at;
  const muted = accepted || dismissed;

  return (
    <div data-finding-id={f.id} style={s.card(!!focused, sevColor, muted)}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        onKeyDown={(e) => {
          // Only the header itself toggles; Enter/Space on a nested link or button keeps its own job.
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setExpanded((x) => !x);
          }
        }}
        style={s.header}
      >
        <div style={s.badgeWrap}>
          <SeverityBadge severity={f.severity as Severity} compact />
        </div>
        <div style={s.headerMain}>
          <div style={s.titleRow}>
            <span style={s.title(muted, dismissed)}>{f.title}</span>
            {external ? (
              <span style={s.sourceBadge}>{sourceName}</span>
            ) : (
              <CategoryTag category={f.category as Category} />
            )}
            {external && f.author && <span style={s.author}>{te("author", { author: f.author })}</span>}
            {flags.map((flag) => (
              <span key={flag} style={s.chip}>
                {te(`flags.${flag}`)}
              </span>
            ))}
            {links?.eval_case && <span style={s.chip}>{te("links.evalCase")}</span>}
            {links?.skill_note && (
              <span style={s.chip}>
                {te("links.skillNote", { name: links.skill_note.skill_name, version: links.skill_note.version })}
              </span>
            )}
            {accepted && <span style={s.acceptedTag}>{t("finding.accepted")}</span>}
            {dismissed && <span style={s.dismissedTag}>{t("finding.dismissed")}</span>}
          </div>
          <div style={s.metaRow}>
            <MonoLink href={fileHref}>
              {f.file}:{lineLabel(f)}
            </MonoLink>
            {commentUrl && (
              <a
                href={commentUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                style={s.commentLink}
              >
                {te("openOnGithub")}
              </a>
            )}
            {!external && <ConfidenceNum value={f.confidence} />}
          </div>
        </div>
        <Icon.ChevronDown size={16} style={s.chevron(expanded)} />
      </div>

      {expanded && (
        <div style={s.body}>
          {external ? (
            // Foreign text: plain text only, never markdown or HTML (AC-60).
            <div style={s.plainBody}>{f.rationale}</div>
          ) : (
            <div style={s.prose}>
              <Markdown>{f.rationale}</Markdown>
            </div>
          )}
          {f.suggestion && (
            <div style={s.suggestionWrap}>
              <div style={s.suggestionLabel}>{t("finding.suggestedFix")}</div>
              {external ? (
                <div style={s.plainBody}>{f.suggestion}</div>
              ) : (
                <div style={s.prose}>
                  <Markdown>{f.suggestion}</Markdown>
                </div>
              )}
            </div>
          )}

          <div style={s.actions}>
            <Button
              kind="secondary"
              size="sm"
              icon="Check"
              disabled={pending}
              active={accepted}
              onClick={() => onAction?.("accept")}
            >
              {t("finding.accept")}
            </Button>
            <Button
              kind="ghost"
              size="sm"
              icon="X"
              disabled={pending}
              active={dismissed}
              onClick={() => onAction?.("dismiss")}
            >
              {t("finding.dismiss")}
            </Button>
            <TurnIntoEvalButton f={f} pending={pending} />
            <AddToSkillButton findingId={f.id} pending={pending} />
          </div>
        </div>
      )}
    </div>
  );
}
