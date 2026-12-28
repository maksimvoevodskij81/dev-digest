import type { CSSProperties } from "react";

export const s = {
  section: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  heading: { margin: 0, fontSize: 14, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  counts: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  statusRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  empty: {
    padding: "12px 14px",
    fontSize: 13,
    color: "var(--text-muted)",
    border: "1px dashed var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
};
