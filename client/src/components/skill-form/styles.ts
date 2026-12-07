import type { CSSProperties } from "react";

export const s = {
  tokens: { fontSize: 12, color: "var(--text-muted)", fontVariantNumeric: "tabular-nums" } satisfies CSSProperties,
  error: { color: "var(--crit)" } satisfies CSSProperties,
} as const;
