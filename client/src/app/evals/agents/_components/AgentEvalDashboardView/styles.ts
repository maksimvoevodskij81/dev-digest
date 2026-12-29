import type { CSSProperties } from "react";

export const s = {
  page: { maxWidth: 1200, margin: "0 auto", padding: "24px 32px", display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  top: { display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap" } satisfies CSSProperties,
  title: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em", margin: 0 } satisfies CSSProperties,
  sub: { color: "var(--text-secondary)", fontSize: 14, marginTop: 4 } satisfies CSSProperties,
  controls: { display: "flex", gap: 8, alignItems: "center" } satisfies CSSProperties,
  select: { background: "var(--bg-surface)", color: "inherit", border: "1px solid var(--border)", borderRadius: 8, padding: "6px 10px", fontSize: 14 } satisfies CSSProperties,
  back: { color: "var(--text-secondary)", fontSize: 14, textDecoration: "none" } satisfies CSSProperties,
  err: { color: "var(--crit)", fontSize: 13 } satisfies CSSProperties,
  heading: { fontSize: 12, letterSpacing: "0.08em", fontWeight: 600, color: "var(--text-secondary)", textTransform: "uppercase", margin: "0 0 8px" } satisfies CSSProperties,
} as const;
