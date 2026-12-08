import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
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
  rowOn: { background: "var(--bg-surface)" } satisfies CSSProperties,
  pick: {
    flex: 1,
    minWidth: 0,
    textAlign: "left",
    background: "transparent",
    border: "none",
    cursor: "pointer",
    fontSize: 12.5,
    wordBreak: "break-all",
    color: "var(--text-primary)",
    padding: 0,
  } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
};
