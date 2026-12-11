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
    width: 760,
    maxWidth: "calc(100vw - 32px)",
    maxHeight: "calc(100vh - 48px)",
    overflow: "auto",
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
  totals: { display: "flex", flexWrap: "wrap", gap: 16 } satisfies CSSProperties,
  muted: { color: "var(--text-secondary)" } satisfies CSSProperties,
  error: { color: "var(--danger, #c0392b)" } satisfies CSSProperties,
  actions: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
  detailLayer: { position: "relative", zIndex: 70 } satisfies CSSProperties,
} as const;
