import type { CSSProperties } from "react";

const field: CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 7,
  border: "1px solid var(--border-strong)",
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
  fontSize: 13,
  outline: "none",
};

export const s = {
  body: { display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", minHeight: 0 } as CSSProperties,
  left: { padding: 20, borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 14 } as CSSProperties,
  right: { padding: 20, display: "flex", flexDirection: "column", gap: 12 } as CSSProperties,
  label: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", display: "block", marginBottom: 6 } as CSSProperties,
  field,
  mono: { ...field, fontFamily: "var(--font-mono, monospace)", resize: "vertical" } as CSSProperties,
  pre: {
    margin: 0,
    padding: 12,
    borderRadius: 8,
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    fontFamily: "var(--font-mono, monospace)",
    fontSize: 12.5,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    maxHeight: 280,
    overflow: "auto",
  } as CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 10 } as CSSProperties,
  footer: { display: "flex", alignItems: "center", gap: 10 } as CSSProperties,
  spacer: { flex: 1 } as CSSProperties,
  banner: (tone: "warn" | "err" | "ok"): CSSProperties => ({
    padding: "8px 12px",
    borderRadius: 8,
    fontSize: 13,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-surface)",
    color: tone === "err" ? "var(--crit)" : tone === "warn" ? "var(--warn, var(--text-primary))" : "var(--text-primary)",
  }),
  expRow: { display: "grid", gridTemplateColumns: "1fr 1.6fr 70px 70px", gap: 8, alignItems: "end" } as CSSProperties,
  expCard: { padding: 10, border: "1px solid var(--border)", borderRadius: 8, display: "flex", flexDirection: "column", gap: 8 } as CSSProperties,
  srOnly: {
    position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden",
    clip: "rect(0,0,0,0)", whiteSpace: "nowrap", border: 0,
  } as CSSProperties,
};
