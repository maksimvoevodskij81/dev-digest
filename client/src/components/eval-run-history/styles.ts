import type { CSSProperties } from "react";

export const s = {
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 } satisfies CSSProperties,
  hint: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 } satisfies CSSProperties,
  th: { textAlign: "left", padding: "10px 12px", fontSize: 11, letterSpacing: "0.06em", color: "var(--text-secondary)", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  td: { padding: "10px 12px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  link: { background: "none", border: "none", padding: 0, color: "inherit", font: "inherit", cursor: "pointer", textDecoration: "underline" } satisfies CSSProperties,
  note: { fontSize: 11, color: "var(--text-secondary)" } satisfies CSSProperties,
  empty: { padding: 24, color: "var(--text-secondary)", textAlign: "center" } satisfies CSSProperties,
} as const;
