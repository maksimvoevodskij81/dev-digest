import type { CSSProperties } from "react";

export const s = {
  bar: { display: "flex", flexDirection: "column", gap: 6 },
  row: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
  note: { fontSize: 12.5, color: "var(--text-secondary)", overflowWrap: "anywhere" },
  warn: { fontSize: 13, color: "var(--crit)" },
  job: { display: "flex", flexDirection: "column", gap: 6, padding: 12, border: "1px solid var(--border)", borderRadius: 8 },
  tail: { margin: 0, maxHeight: 220, overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
} satisfies Record<string, CSSProperties>;
