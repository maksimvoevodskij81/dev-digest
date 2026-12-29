import type { CSSProperties } from "react";

export const s = {
  page: { padding: "24px 32px 44px", maxWidth: 1200, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  title: { margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  repo: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  note: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
};
