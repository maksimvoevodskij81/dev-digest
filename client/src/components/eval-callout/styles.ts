import type { CSSProperties } from "react";

export const s = {
  root: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: "12px 14px",
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-surface)",
    fontSize: 13,
  } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  label: { fontSize: 11, letterSpacing: 1, color: "var(--text-secondary)", fontWeight: 600 } satisfies CSSProperties,
  headline: { fontWeight: 600 } satisfies CSSProperties,
  muted: { color: "var(--text-secondary)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 2, margin: 0, padding: 0, listStyle: "none" } satisfies CSSProperties,
  group: { display: "flex", flexWrap: "wrap", gap: 6, alignItems: "baseline" } satisfies CSSProperties,
  groupLabel: { fontWeight: 600 } satisfies CSSProperties,
} as const;
