import type { CSSProperties } from "react";

export const s = {
  root: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: 14,
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  head: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 } satisfies CSSProperties,
  heading: { margin: 0, fontSize: 15, fontWeight: 600 } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  item: { display: "flex", alignItems: "center", gap: 8, fontSize: 13 } satisfies CSSProperties,
  warn: { fontSize: 12.5, color: "var(--warning, #b7791f)" } satisfies CSSProperties,
  note: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
};
