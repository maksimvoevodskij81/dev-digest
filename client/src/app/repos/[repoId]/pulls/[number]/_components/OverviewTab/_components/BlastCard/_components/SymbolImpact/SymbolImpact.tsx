"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BlastRadiusResponse } from "@devdigest/shared/contracts/blast.js";
import type { DownstreamImpact } from "@devdigest/shared/contracts/brief.js";
import { callerHref, callerLabel } from "../../helpers";
import { s } from "./styles";

interface SymbolImpactProps {
  impact: DownstreamImpact;
  data: Pick<BlastRadiusResponse, "repo_full_name" | "commit_sha">;
}

function ChipRow({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div style={s.chipRow}>
      <span style={s.chipLabel}>{label}</span>
      {items.map((it) => (
        <span key={it} style={s.chip}>
          {it}
        </span>
      ))}
    </div>
  );
}

export function SymbolImpact({ impact, data }: SymbolImpactProps) {
  const t = useTranslations("blast");
  return (
    <li>
      <div>
        <span style={s.name}>{impact.symbol}</span>
        <span style={s.count}>{t("callerCount", { count: impact.callers.length })}</span>
      </div>
      {impact.callers.length > 0 && (
        <ul style={s.callers}>
          {impact.callers.map((c) => (
            <li key={`${c.file}:${c.line}:${c.name}`}>
              <a
                href={callerHref(data, c)}
                target="_blank"
                rel="noopener noreferrer"
                style={s.link}
                aria-label={t("callerAt", { file: c.file, line: c.line })}
              >
                {callerLabel(c)}
              </a>
              <span style={s.callerName}>{c.name}</span>
            </li>
          ))}
        </ul>
      )}
      <ChipRow label={t("endpointsLabel")} items={impact.endpoints_affected} />
      <ChipRow label={t("cronsLabel")} items={impact.crons_affected} />
    </li>
  );
}
