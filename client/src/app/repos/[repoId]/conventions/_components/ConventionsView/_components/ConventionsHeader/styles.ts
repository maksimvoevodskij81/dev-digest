import type { CSSProperties } from "react";

export const s = {
  header: { display: "flex", alignItems: "center", gap: 14, marginBottom: 20, flexWrap: "wrap" } satisfies CSSProperties,
  headerText: { flex: 1, minWidth: 260 } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  repo: { fontWeight: 600 } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 4 } satisfies CSSProperties,
  dropped: { fontSize: 12.5, color: "var(--text-muted)", marginTop: 2 } satisfies CSSProperties,
  accepted: { fontSize: 13, color: "var(--text-secondary)", whiteSpace: "nowrap" } satisfies CSSProperties,
  acceptedNum: { fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
} as const;
