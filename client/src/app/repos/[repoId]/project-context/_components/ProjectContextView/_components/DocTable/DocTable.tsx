"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, EmptyState, TextInput } from "@devdigest/ui";
import type { ProjectDoc } from "@devdigest/shared/contracts/project-context.js";
import { s } from "./styles";

export interface DocTableProps {
  docs: readonly ProjectDoc[];
  roots: readonly string[];
  selected: string | null;
  onSelect: (path: string) => void;
}

/** Document list with path search. Each row selects through a native button (keyboard works). */
export function DocTable({ docs, roots, selected, onSelect }: DocTableProps) {
  const t = useTranslations("context");
  const [query, setQuery] = React.useState("");
  const q = query.trim().toLowerCase();
  const visible = q ? docs.filter((d) => d.path.toLowerCase().includes(q)) : docs;

  return (
    <div style={s.root}>
      <TextInput
        value={query}
        onChange={setQuery}
        placeholder={t("picker.searchPlaceholder")}
        aria-label={t("picker.searchLabel")}
      />
      {visible.length === 0 ? (
        <EmptyState
          icon="Folder"
          title={t("picker.noMatch.title")}
          body={t("picker.noMatch.body", { roots: roots.join(", ") })}
        />
      ) : (
        <ul style={s.list}>
          {visible.map((d) => (
            <li key={d.path} style={{ ...s.row, ...(d.path === selected ? s.rowOn : null) }}>
              <button
                type="button"
                className="mono"
                style={s.pick}
                aria-pressed={d.path === selected}
                aria-label={t("page.select", { path: d.path })}
                onClick={() => onSelect(d.path)}
              >
                {d.path}
              </button>
              <Badge>{t(`picker.type.${d.type}`)}</Badge>
              <span style={s.meta}>
                {d.tokens_estimated
                  ? t("picker.tokensEstimate", { tokens: d.tokens })
                  : t("picker.tokens", { tokens: d.tokens })}
              </span>
              <span style={s.meta}>{t("page.usedBy", { count: d.used_by_agents })}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
