import type { CSSProperties } from "react";

export const s = {
  row: { display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-surface)" } satisfies CSSProperties,
  icon: { display: "inline-flex", width: 20, justifyContent: "center", flexShrink: 0 } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  name: { fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  sub: { fontSize: 13, color: "var(--text-secondary)", marginTop: 2 } satisfies CSSProperties,
  err: { color: "var(--danger, #e5484d)" } satisfies CSSProperties,
  label: { fontSize: 12, padding: "3px 8px", borderRadius: 6, background: "var(--bg-hover)", color: "var(--text-secondary)" } satisfies CSSProperties,
  actions: { display: "flex", gap: 4, alignItems: "center" } satisfies CSSProperties,
} as const;
