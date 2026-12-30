/* CommentBody — the text of one GitHub comment. Foreign text: Markdown only, HTML is never rendered
   and images are never loaded (see Markdown in @devdigest/ui). "Show original" has every character. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Markdown } from "@devdigest/ui";
import type { DiscussionComment } from "@devdigest/shared/contracts/pr-discussion.js";
import { Translate } from "@/components/translate";
import { parseComment, preview, toText, type Block } from "./helpers";
import { s } from "./styles";

function Blocks({ blocks, open }: { blocks: Block[]; open: boolean }) {
  const t = useTranslations("externalFindings");
  return blocks.map((b, i) =>
    b.kind === "text" ? (
      <Markdown key={i}>{b.text}</Markdown>
    ) : (
      <details key={i} open={open}>
        <summary style={s.fold}>{b.title || t("discussion.details")}</summary>
        <div style={s.foldBody}>
          <Blocks blocks={b.blocks} open={open} />
        </div>
      </details>
    ),
  );
}

export function CommentBody({ body, is_person }: Pick<DiscussionComment, "body" | "is_person">) {
  const t = useTranslations("externalFindings");
  const [all, setAll] = React.useState(false);
  const [original, setOriginal] = React.useState(false);
  const blocks = React.useMemo(() => parseComment(body), [body]);
  // A person's text is never folded: the condition that matters is often in its last line.
  const { shown, hidden } = is_person ? { shown: blocks, hidden: 0 } : preview(blocks);
  const hasMarkup = /[<>[\]*_#`|~\\&]/.test(body);
  return (
    <div style={s.root}>
      {original ? (
        <div style={s.original}>{body}</div>
      ) : (
        <div className="dd-comment" style={s.text}>
          <Blocks blocks={all ? blocks : shown} open={is_person} />
        </div>
      )}
      <div style={s.actions}>
        {hidden > 0 && !original && (
          <button type="button" aria-expanded={all} onClick={() => setAll((o) => !o)} style={s.more}>
            {all ? t("discussion.showLess") : t("discussion.showRest", { count: hidden })}
          </button>
        )}
        {hasMarkup && (
          <button type="button" aria-pressed={original} onClick={() => setOriginal((o) => !o)} style={s.more}>
            {t("discussion.showOriginal")}
          </button>
        )}
      </div>
      <Translate text={toText(blocks)} />
    </div>
  );
}
