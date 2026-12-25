import type { CSSProperties } from "react";

export const s = {
  tile: {
    flex: "1 1 200px",
    padding: 16,
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    display: "flex",
    flexDirection: "column",
    gap: 4,
  } satisfies CSSProperties,
  tileLabel: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  tileValue: { fontSize: 24, fontWeight: 700 } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  row: { display: "flex", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
};
