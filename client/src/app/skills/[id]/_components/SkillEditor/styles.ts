import type { CSSProperties } from "react";

export const s = {
  page: { display: "flex", flexDirection: "column", minHeight: "calc(100vh - 52px)" } satisfies CSSProperties,
  head: { padding: "16px 28px 0" } satisfies CSSProperties,
  back: {
    fontSize: 13,
    color: "var(--text-secondary)",
    background: "none",
    border: "none",
    padding: 0,
    cursor: "pointer",
    marginBottom: 10,
  } satisfies CSSProperties,
  titleRow: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  title: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  tabsBar: { marginTop: 14 } satisfies CSSProperties,
  body: { flex: 1, padding: 28 } satisfies CSSProperties,
  loading: { padding: 28, display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
} as const;
