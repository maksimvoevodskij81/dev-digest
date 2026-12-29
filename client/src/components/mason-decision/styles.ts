import type { CSSProperties } from "react";

export const s = {
  bar: { display: "flex", flexDirection: "column", gap: 6 },
  row: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
  note: { fontSize: 12.5, color: "var(--text-secondary)", overflowWrap: "anywhere" },
  warn: { fontSize: 13, color: "var(--crit)" },
  field: { width: "100%", resize: "vertical", padding: "10px 12px", fontSize: 14, lineHeight: 1.5, border: "1px solid var(--border-strong)", borderRadius: 7, background: "var(--bg-elevated)", color: "var(--text-primary)" },
  title: { fontSize: 18, fontWeight: 700, letterSpacing: "-0.01em" },
  label: { fontSize: 13, fontWeight: 600, color: "var(--text-primary)" },
  link: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--accent-text)", textDecoration: "underline" },
  advice: { display: "flex", flexDirection: "column", gap: 4, padding: "12px 14px", borderLeft: "3px solid var(--accent)", borderRadius: 6, background: "var(--accent-bg)", fontSize: 14, overflowWrap: "anywhere" },
  risks: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6, fontSize: 14 },
  risk: { display: "flex", gap: 10, padding: "8px 12px", borderRadius: 6, background: "var(--warn-bg)", overflowWrap: "anywhere" },
  checks: { margin: 0, padding: "10px 14px", listStyle: "none", display: "flex", flexDirection: "column", gap: 7, border: "1px solid var(--border)", borderRadius: 8, fontSize: 14 },
  check: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" },
  answer: { display: "flex", flexDirection: "column", gap: 4, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 6, fontSize: 14, overflowWrap: "anywhere" },
  list: { margin: 0, paddingLeft: 18, fontSize: 13, display: "flex", flexDirection: "column", gap: 2 },
  job: { display: "flex", flexDirection: "column", gap: 6, padding: 12, border: "1px solid var(--border)", borderRadius: 8 },
  tail: { margin: 0, maxHeight: 220, overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
} satisfies Record<string, CSSProperties>;
