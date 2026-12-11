import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  repo: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    maxHeight: 360,
    overflow: "auto",
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  row: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 12px",
    borderBottom: "1px solid var(--border)",
    flexWrap: "wrap",
  } satisfies CSSProperties,
  path: { fontSize: 12.5, flex: 1, minWidth: 0, wordBreak: "break-all" } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  footer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap",
  } satisfies CSSProperties,
  warn: { fontSize: 12.5, color: "var(--warning, #b7791f)" } satisfies CSSProperties,
  note: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
};
