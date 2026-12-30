import type { CSSProperties } from "react";

const text = {
  fontSize: 13,
  lineHeight: 1.55,
  color: "var(--text-secondary)",
  overflowWrap: "anywhere",
} satisfies CSSProperties;

export const s = {
  root: { marginTop: 8 } satisfies CSSProperties,
  text,
  original: { ...text, whiteSpace: "pre-wrap" } satisfies CSSProperties,
  fold: { cursor: "pointer", fontWeight: 600, color: "var(--text-primary)", margin: "4px 0" } satisfies CSSProperties,
  foldBody: { padding: "6px 0 2px 14px" } satisfies CSSProperties,
  actions: { display: "flex", gap: 14, flexWrap: "wrap" } satisfies CSSProperties,
  more: {
    padding: 0,
    border: "none",
    background: "none",
    font: "inherit",
    fontSize: 12,
    cursor: "pointer",
    color: "var(--accent, var(--text-secondary))",
  } satisfies CSSProperties,
};
