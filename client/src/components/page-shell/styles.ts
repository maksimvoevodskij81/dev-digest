import type { CSSProperties } from "react";

/** Co-located styles for PageShell (extracted from inline styles). */
export const s = {
  container: { padding: "24px 32px 44px", maxWidth: 1200, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  headerRow: { display: "flex", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 4 } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 4 } satisfies CSSProperties,
  actions: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
} as const;

/** The frame around a data table: the same on every page. */
export const tableCard = { border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-surface)", overflowX: "auto" } satisfies CSSProperties;

