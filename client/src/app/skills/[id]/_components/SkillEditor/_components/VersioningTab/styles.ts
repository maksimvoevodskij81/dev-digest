import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 820 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  hint: { fontSize: 13, color: "var(--text-secondary)", margin: "6px 0 16px" } satisfies CSSProperties,
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    border: "1px solid var(--border)",
    borderRadius: 8,
    overflow: "hidden",
  } satisfies CSSProperties,
  row: (current: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 14,
    padding: "10px 14px",
    borderBottom: "1px solid var(--border)",
    background: current ? "var(--bg-hover)" : "var(--bg-elevated)",
  }),
  version: { fontSize: 13, fontWeight: 600, width: 48 } satisfies CSSProperties,
  date: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  right: { marginLeft: "auto" } satisfies CSSProperties,
  actions: { marginLeft: "auto", display: "flex", gap: 8 } satisfies CSSProperties,
} as const;
