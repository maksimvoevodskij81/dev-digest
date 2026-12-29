import type { CSSProperties } from "react";

export const s = {
  card: { display: "flex", flexDirection: "column", gap: 10, padding: 16, border: "1px solid var(--border-strong)", borderRadius: 8, background: "var(--bg-surface)" } as CSSProperties,
  head: { display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" } as CSSProperties,
  ticket: { fontSize: 13, fontWeight: 600, color: "var(--accent-text)", textDecoration: "underline" } as CSSProperties,
  title: { fontSize: 15, fontWeight: 600, color: "var(--text-primary)", overflowWrap: "anywhere" } as CSSProperties,
  when: { marginLeft: "auto", fontSize: 12.5, color: "var(--text-secondary)" } as CSSProperties,
  text: { fontSize: 14, color: "var(--text-secondary)", overflowWrap: "anywhere" } as CSSProperties,
  meta: { fontSize: 12.5, color: "var(--text-secondary)", overflowWrap: "anywhere" } as CSSProperties,
};
