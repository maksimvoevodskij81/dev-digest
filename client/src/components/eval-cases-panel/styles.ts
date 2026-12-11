import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  bar: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  heading: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  title: { margin: 0, fontSize: 18, fontWeight: 600 } satisfies CSSProperties,
  summary: { fontSize: 12, padding: "2px 8px", borderRadius: 6, background: "var(--bg-hover)", color: "var(--text-secondary)" } satisfies CSSProperties,
  actions: { display: "flex", gap: 8 } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 8, margin: 0, padding: 0, listStyle: "none" } satisfies CSSProperties,
  empty: { padding: 24, textAlign: "center", color: "var(--text-secondary)", border: "1px dashed var(--border)", borderRadius: 10 } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--danger, #e5484d)" } satisfies CSSProperties,
  section: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  sectionTitle: { margin: 0, fontSize: 13, fontWeight: 600, letterSpacing: 1, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
