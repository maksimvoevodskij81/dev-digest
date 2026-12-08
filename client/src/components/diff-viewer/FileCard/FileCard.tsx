/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES, FOCUS_HIGHLIGHT_MS } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { findingsForFile, partitionFindings, worstSeverity, type DiffFindingApi } from "../findings";
import { s, chevronFor, fileDotFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { UnanchoredFindings } from "../UnanchoredFindings";
import { OutdatedComments } from "../OutdatedComments";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

/** Findings anchored to a given parsed line (undefined when none). */
function findingsForLine(
  ln: Line,
  matched: Map<string, FindingRecord[]>
): FindingRecord[] | undefined {
  if (matched.size === 0) return undefined;
  const out: FindingRecord[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out.length > 0 ? out : undefined;
}

export function FileCard({
  file,
  commenting,
  findings,
  defaultOpen,
  focusLine,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  defaultOpen?: boolean;
  /** Set when this file is the deep-link target; `line: null` = header only. */
  focusLine?: { line: number | null } | null;
}) {
  const t = useTranslations("shell");
  const tp = useTranslations();
  const [open, setOpen] = React.useState(
    !!focusLine || (defaultOpen ?? (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES)
  );
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);

  // Deep link: force open, then (after the lines are rendered) scroll once and mark the line.
  const isTarget = !!focusLine;
  const targetLine = focusLine?.line ?? null;
  const headerRef = React.useRef<HTMLDivElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const doneRef = React.useRef<string | null>(null);
  const [marked, setMarked] = React.useState(false);
  const [outside, setOutside] = React.useState(false);
  const focusedIndex =
    targetLine === null ? -1 : lines.findIndex((l) => l.kind !== "hunk" && l.newNo === targetLine);

  React.useEffect(() => {
    if (!isTarget) {
      doneRef.current = null;
      setOutside(false);
      return;
    }
    if (!open) setOpen(true);
  }, [isTarget, targetLine, open]);

  React.useEffect(() => {
    if (!isTarget || !open) return;
    const key = String(targetLine);
    if (doneRef.current === key) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const raf = requestAnimationFrame(() => {
      doneRef.current = key;
      const row =
        targetLine === null
          ? null
          : bodyRef.current?.querySelector<HTMLElement>(`[data-new-line="${targetLine}"]`) ?? null;
      if (row) {
        row.scrollIntoView({ block: "center" });
        setMarked(true);
        timer = setTimeout(() => setMarked(false), FOCUS_HIGHLIGHT_MS);
      } else {
        headerRef.current?.scrollIntoView({ block: "start" });
        setOutside(targetLine !== null);
      }
    });
    return () => {
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [isTarget, open, targetLine, lines]);

  const allFindings = findings?.findings;
  const fileFindings = React.useMemo(
    () => (allFindings ? findingsForFile(allFindings, file.path) : []),
    [allFindings, file.path]
  );
  const { matchedFindings, unanchoredFindings } = React.useMemo(() => {
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    const p = partitionFindings(fileFindings, renderedKeys);
    return { matchedFindings: p.matched, unanchoredFindings: p.unanchored };
  }, [fileFindings, lines]);
  const worst = worstSeverity(fileFindings);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div style={s.fileCard}>
      <div ref={headerRef} onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        {worst && fileFindings.length > 0 && (
          <span
            role="img"
            aria-label={tp("prReview.smartDiff.fileHasFindings")}
            style={fileDotFor(SEV[worst].c)}
          />
        )}
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div ref={bodyRef} style={s.fileBody}>
          {outside && isTarget ? <div style={s.noDiff}>{t("diffViewer.lineOutsideHunks")}</div> : null}
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                findings={findingsForLine(ln, matchedFindings)}
                renderFinding={findings?.renderFinding}
                show={findings?.show}
                highlighted={marked && i === focusedIndex}
              />
            ))
          )}
          {findings && findings.show && (
            <UnanchoredFindings findings={unanchoredFindings} renderFinding={findings.renderFinding} />
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
        </div>
      )}
    </div>
  );
}
