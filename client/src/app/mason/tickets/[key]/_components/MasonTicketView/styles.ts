import type { CSSProperties } from "react";

export const s = {
  page: { padding: 24, display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  h1: { margin: 0, fontSize: 20 } satisfies CSSProperties,
  h2: { margin: "0 0 8px", fontSize: 15, fontWeight: 700 } satisfies CSSProperties,
  meta: { display: "flex", gap: 16, flexWrap: "wrap", color: "var(--text-secondary)", fontSize: 13 } satisfies CSSProperties,
  muted: { margin: 0, color: "var(--text-secondary)", fontSize: 13 } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  table: { borderCollapse: "collapse", width: "100%", fontSize: 13 } satisfies CSSProperties,
  th: { textAlign: "left", padding: "6px 8px", borderBottom: "1px solid var(--border)", color: "var(--text-secondary)" } satisfies CSSProperties,
  td: { padding: "6px 8px", borderBottom: "1px solid var(--border)", verticalAlign: "top", overflowWrap: "anywhere" } satisfies CSSProperties,
  code: { display: "block", padding: 10, background: "var(--bg-subtle, rgba(127,127,127,0.12))", borderRadius: 6, fontFamily: "var(--font-mono, monospace)", fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere" } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  current: { fontWeight: 700 } satisfies CSSProperties,
} as const;
