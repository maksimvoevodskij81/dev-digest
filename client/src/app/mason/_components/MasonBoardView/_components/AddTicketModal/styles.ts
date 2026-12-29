import type { CSSProperties } from "react";

export const s = {
  body: { padding: 24, display: "flex", flexDirection: "column", gap: 14, fontSize: 14 },
  label: { fontSize: 13, fontWeight: 600 },
  input: { width: "100%", padding: "10px 12px", fontSize: 14, border: "1px solid var(--border-strong)", borderRadius: 7, background: "var(--bg-elevated)", color: "var(--text-primary)" },
  hint: { margin: 0, fontSize: 13, color: "var(--text-secondary)" },
  error: { margin: 0, fontSize: 13, color: "var(--crit)" },
  card: { display: "flex", flexDirection: "column", gap: 6, padding: 14, border: "1px solid var(--border-strong)", borderRadius: 8, background: "var(--bg-surface)", overflowWrap: "anywhere" },
  title: { fontSize: 16, fontWeight: 600 },
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 },
  link: { color: "var(--accent-text)", textDecoration: "underline" },
} satisfies Record<string, CSSProperties>;
