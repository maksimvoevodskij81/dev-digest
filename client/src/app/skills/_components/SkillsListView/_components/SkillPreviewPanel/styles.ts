import type { CSSProperties } from "react";

export const s = {
  footer: { display: "flex", justifyContent: "flex-end", gap: 10 } satisfies CSSProperties,
  meta: {
    display: "grid",
    gridTemplateColumns: "110px 1fr",
    rowGap: 10,
    columnGap: 12,
    fontSize: 13,
    margin: "0 0 20px",
  } satisfies CSSProperties,
  dt: { color: "var(--text-muted)" } satisfies CSSProperties,
  dd: { margin: 0, color: "var(--text-primary)" } satisfies CSSProperties,
  bodyHead: { display: "flex", alignItems: "center", gap: 10, marginBottom: 10 } satisfies CSSProperties,
  bodyLabel: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", flex: 1 } satisfies CSSProperties,
  body: {
    padding: 16,
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
    fontSize: 14,
  } satisfies CSSProperties,
} as const;
