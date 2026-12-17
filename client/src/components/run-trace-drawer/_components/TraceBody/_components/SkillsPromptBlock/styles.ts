import type { CSSProperties } from "react";

export const s = {
  head: { display: "flex", alignItems: "center", gap: 10, padding: "8px 12px" } satisfies CSSProperties,
  badge: { marginLeft: "auto" } satisfies CSSProperties,
  list: { padding: "0 12px 10px 24px", display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
} as const;
