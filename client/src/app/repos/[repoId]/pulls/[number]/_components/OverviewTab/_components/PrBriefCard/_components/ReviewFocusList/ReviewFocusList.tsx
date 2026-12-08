"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ReviewFocusItem } from "@devdigest/shared/contracts/brief.js";
import { s } from "../../styles";

interface ReviewFocusListProps {
  items: ReviewFocusItem[];
  onOpenFile: (file: string, line: number) => void;
}

/** Plain text only: model strings are text nodes, never HTML or links. */
export function ReviewFocusList({ items, onOpenFile }: ReviewFocusListProps) {
  const t = useTranslations("brief");
  return (
    <section>
      <h3 style={s.sectionTitle}>{t("focus.title")}</h3>
      {items.length === 0 ? (
        <div style={s.muted}>{t("focus.empty")}</div>
      ) : (
        <ul style={{ ...s.list, marginTop: 8 }}>
          {items.map((it, i) => (
            <li key={i}>
              <button type="button" style={s.linkBtn} onClick={() => onOpenFile(it.file, it.line)}>
                {`${it.file}:${it.line} - ${it.reason}`}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
