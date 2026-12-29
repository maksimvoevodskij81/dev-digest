"use client";

import { useTranslations } from "next-intl";
import type { CiRunDetail } from "@devdigest/shared/contracts/ci-export";
import { safeHttpsUrl } from "../../lib/github-urls";
import { Badge } from "@devdigest/ui";
import { TONE } from "../../lib/tone";
import { tableCard } from "../page-shell";
import { formatCost, formatDuration, shortSha } from "./helpers";

export interface CiRunsTableProps {
  runs: readonly CiRunDetail[];
  /** Called with the run id on row click, or Enter/Space on the PR button. */
  onOpen: (id: string) => void;
}

/** Contract status (`CiRunStatus`) -> message key under `runs.status`. */
const STATUS_KEYS = { succeeded: "succeeded", no_findings: "noFindings", failed: "failed", running: "running" } as const;
const VERDICT_TONE: Record<string, keyof typeof TONE> = { approve: "ok", request_changes: "crit" };
const th = { textAlign: "left", padding: "10px 12px", fontSize: 12, fontWeight: 600, color: "var(--text-secondary)", whiteSpace: "nowrap" } as const;
const td = { padding: "10px 12px" } as const;

export function CiRunsTable({ runs, onOpen }: CiRunsTableProps) {
  const t = useTranslations("ci.runs");
  const status = (v: string | null) =>
    v && Object.hasOwn(STATUS_KEYS, v) ? t(`status.${STATUS_KEYS[v as keyof typeof STATUS_KEYS]}`) : v;
  const cols = ["repo", "pr", "agent", "verdict", "findings", "cost", "duration", "sha", "actions"] as const;

  return (
    <div style={tableCard}>
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
      <thead>
        <tr>
          {cols.map((c) => (
            <th key={c} scope="col" style={th}>
              {t(`columns.${c}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => {
          const url = safeHttpsUrl(r.github_url);
          const pr = r.pr_number != null ? `#${r.pr_number}` : "—";
          return (
            // Mouse: whole row. Keyboard: the PR button (its click bubbles here).
            <tr key={r.id} onClick={() => onOpen(r.id)} style={{ cursor: "pointer", borderTop: "1px solid var(--border)" }}>
              <td style={td}>{r.repo}</td>
              <td style={td}>
                <button type="button" aria-label={`${t("view")}: ${r.repo} ${pr}`} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: "inherit", cursor: "pointer", textDecoration: "underline" }}>
                  {pr}
                </button>
              </td>
              <td style={td}>{r.agent ?? "—"}</td>
              <td style={td}>
                {r.verdict ? <Badge {...TONE[VERDICT_TONE[r.verdict.toLowerCase()] ?? "neutral"]}>{r.verdict.toLowerCase().replaceAll("_", " ")}</Badge> : "—"}
                {r.status && <span style={{ marginLeft: 6, color: "var(--text-secondary)" }}>({status(r.status)})</span>}
              </td>
              <td style={td}>{r.findings_count ?? "—"}</td>
              <td style={td}>{formatCost(r.cost_usd, t("costUnknown"))}</td>
              <td style={td}>{formatDuration(r.duration_s)}</td>
              <td className="mono" style={td}>{shortSha(r.commit_sha)}</td>
              <td style={td}>
                {url ? (
                  <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent-text)", textDecoration: "underline" }} onClick={(e) => e.stopPropagation()}>
                    {t("openActions")}
                  </a>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}
