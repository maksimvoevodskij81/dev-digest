import type { CSSProperties } from "react";

export const s = {
  bar: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", border: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  legend: { fontSize: 12, color: "var(--text-muted)", marginRight: 4, padding: 0 } satisfies CSSProperties,
};
