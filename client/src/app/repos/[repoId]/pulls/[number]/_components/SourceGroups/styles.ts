import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 18 } satisfies CSSProperties,
  toolbar: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  groupHeading: { margin: "0 0 10px", fontSize: 14, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  counts: { fontSize: 12, fontWeight: 400, color: "var(--text-muted)", marginLeft: 10 } satisfies CSSProperties,
  quiet: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  importResult: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
};
