/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { commentTargetFor, type CommentThread, type DiffCommentApi, cs } from "../comments";
import { worstSeverity } from "../findings";
import { type Line } from "../helpers";
import { s, fs, focusRow, lineRowFor, lineSignFor, lineBarFor } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  findings,
  renderFinding,
  show,
  highlighted,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  findings?: FindingRecord[];
  renderFinding?: (f: FindingRecord) => React.ReactNode;
  /** Whether finding cards are shown (bar + label show regardless). */
  show?: boolean;
  /** Marks the deep-linked line. */
  highlighted?: boolean;
}) {
  const t = useTranslations();
  const [hover, setHover] = React.useState(false);
  const [composing, setComposing] = React.useState(false);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const showAdd = hover && !!target && !composing;
  const lineFindings = findings ?? [];
  const worst = worstSeverity(lineFindings);
  const worstColor = worst ? SEV[worst].c : null;

  return (
    <div
      style={cs.rowWrap}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        data-new-line={ln.newNo ?? undefined}
        data-focus-target={highlighted ? "true" : undefined}
        style={{
          ...(worstColor ? { ...lineRowFor(ln.kind), ...lineBarFor(worstColor) } : lineRowFor(ln.kind)),
          ...(highlighted ? focusRow : null),
        }}
      >
        <span className="mono tnum" style={{ ...s.lineNo, position: "relative" }}>
          {showAdd && target && (
            <button
              type="button"
              title="Add a comment on this line"
              aria-label="Add a comment on this line"
              onClick={() => setComposing(true)}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {worst && worstColor && (
          <span style={{ ...fs.lineLabel, color: worstColor }}>{t(`prReview.smartDiff.lineLabel.${worst}`)}</span>
        )}
      </div>

      {show &&
        renderFinding &&
        lineFindings.map((f) => (
          <div key={f.id} style={fs.findingWrap}>
            {renderFinding(f)}
          </div>
        ))}

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
