/* SourceFilterBar — source and decision filters of the Findings tab. Every option is a real
   button with aria-pressed, so the state is read as text and the bar works with Tab. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { Decision } from "@/lib/external-findings";
import { s } from "./styles";

export const DECISIONS: Decision[] = ["open", "accepted", "dismissed"];

export interface SourceOption {
  value: string;
  label: string;
}

export function SourceFilterBar({
  sourceOptions,
  sources,
  decisions,
  onSourcesChange,
  onDecisionsChange,
}: {
  sourceOptions: SourceOption[];
  /** Selected sources; empty = all. */
  sources: string[];
  /** Selected decisions; empty = all. */
  decisions: Decision[];
  onSourcesChange: (next: string[]) => void;
  onDecisionsChange: (next: Decision[]) => void;
}) {
  const te = useTranslations("externalFindings");
  const toggle = <T extends string>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const active = sources.length > 0 || decisions.length > 0;

  return (
    <div style={s.bar} role="group" aria-label={te("filter.label")}>
      <fieldset style={s.row}>
        <legend style={s.legend}>{te("filter.sources")}</legend>
        <Button size="sm" kind={sources.length === 0 ? "primary" : "ghost"} aria-pressed={sources.length === 0} onClick={() => onSourcesChange([])}>
          {te("filter.all")}
        </Button>
        {sourceOptions.map((o) => (
          <Button
            key={o.value}
            size="sm"
            kind={sources.includes(o.value) ? "primary" : "ghost"}
            aria-pressed={sources.includes(o.value)}
            onClick={() => onSourcesChange(toggle(sources, o.value))}
          >
            {o.label}
          </Button>
        ))}
      </fieldset>
      <fieldset style={s.row}>
        <legend style={s.legend}>{te("filter.decisions")}</legend>
        {DECISIONS.map((d) => (
          <Button
            key={d}
            size="sm"
            kind={decisions.includes(d) ? "primary" : "ghost"}
            aria-pressed={decisions.includes(d)}
            onClick={() => onDecisionsChange(toggle(decisions, d))}
          >
            {te(`filter.${d}`)}
          </Button>
        ))}
        {active && (
          <Button
            size="sm"
            kind="ghost"
            onClick={() => {
              onSourcesChange([]);
              onDecisionsChange([]);
            }}
          >
            {te("filter.clear")}
          </Button>
        )}
      </fieldset>
    </div>
  );
}
