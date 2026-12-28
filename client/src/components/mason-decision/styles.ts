import type { CSSProperties } from "react";

export const s = {
  bar: { display: "flex", flexDirection: "column", gap: 6 },
  row: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
  note: { fontSize: 12.5, color: "var(--text-secondary)", overflowWrap: "anywhere" },
  warn: { fontSize: 13, color: "var(--crit)" },
  field: { flex: "1 1 260px", minWidth: 0, padding: "5px 8px", fontSize: 13, border: "1px solid var(--border)", borderRadius: 6, background: "var(--bg)", color: "var(--text-primary)" },
  list: { margin: 0, paddingLeft: 18, fontSize: 13, display: "flex", flexDirection: "column", gap: 2 },
  job: { display: "flex", flexDirection: "column", gap: 6, padding: 12, border: "1px solid var(--border)", borderRadius: 8 },
  tail: { margin: 0, maxHeight: 220, overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
} satisfies Record<string, CSSProperties>;
