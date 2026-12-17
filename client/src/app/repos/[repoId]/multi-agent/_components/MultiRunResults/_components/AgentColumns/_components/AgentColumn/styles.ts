import type { CSSProperties } from "react";

export const s = {
  col: {
    flex: "1 1 260px",
    minWidth: 240,
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 12,
    display: "flex",
    flexDirection: "column",
    gap: 8,
  } satisfies CSSProperties,
  name: { fontWeight: 600 } satisfies CSSProperties,
  status: { display: "flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  meta: { display: "flex", gap: 12, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  error: { color: "var(--crit)", fontSize: 13 } satisfies CSSProperties,
};
