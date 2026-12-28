import type { CSSProperties } from "react";

export const s = {
  heading: { margin: "0 0 4px", fontSize: 14, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  hint: { margin: "0 0 8px", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  error: { margin: 0, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  row: { borderTop: "1px solid var(--border)", padding: "8px 0" } satisfies CSSProperties,
  head: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" } satisfies CSSProperties,
  toggle: { background: "none", border: 0, padding: 0, color: "inherit", cursor: "pointer", display: "inline-flex" } satisfies CSSProperties,
  where: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  names: { fontSize: 12, color: "var(--text-secondary)", marginTop: 4 } satisfies CSSProperties,
  member: { marginTop: 8, paddingLeft: 20 } satisfies CSSProperties,
} as const;
