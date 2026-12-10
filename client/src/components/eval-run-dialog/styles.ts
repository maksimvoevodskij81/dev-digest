import type { CSSProperties } from "react";

export const s = {
  overlay: {
    position: "fixed",
    inset: 0,
    zIndex: 60,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(0,0,0,0.45)",
  } satisfies CSSProperties,
  panel: {
    width: 440,
    maxWidth: "calc(100vw - 32px)",
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: 20,
    borderRadius: 12,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    fontSize: 13,
  } satisfies CSSProperties,
  title: { margin: 0, fontSize: 16, fontWeight: 600 } satisfies CSSProperties,
  field: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  rows: { display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  row: { display: "flex", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  muted: { color: "var(--text-secondary)" } satisfies CSSProperties,
  error: { color: "var(--danger, #c0392b)" } satisfies CSSProperties,
  actions: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
} as const;
