import type { CSSProperties } from "react";

export const s = {
  summary: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: 0,
    border: "none",
    background: "none",
    cursor: "pointer",
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  body: { marginTop: 10 } satisfies CSSProperties,
};
