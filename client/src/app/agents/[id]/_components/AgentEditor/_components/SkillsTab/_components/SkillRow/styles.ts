import type { CSSProperties } from "react";

interface RowState {
  linked: boolean;
  dragging: boolean;
  dropTarget: boolean;
  disabled: boolean;
}

export const s = {
  row: ({ linked, dragging, dropTarget, disabled }: RowState): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    borderBottom: "1px solid var(--border)",
    borderTop: dropTarget ? "2px solid var(--accent)" : "2px solid transparent",
    background: linked ? "var(--bg-elevated)" : "transparent",
    opacity: dragging ? 0.4 : disabled ? 0.55 : 1,
    cursor: linked ? "grab" : "default",
    outlineOffset: -2,
  }),
  handle: (linked: boolean): CSSProperties => ({
    display: "inline-flex",
    color: "var(--text-muted)",
    visibility: linked ? "visible" : "hidden",
  }),
  toggle: { display: "inline-flex", cursor: "pointer" } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  name: { fontSize: 13.5, fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" } satisfies CSSProperties,
  disabled: {
    fontSize: 11.5,
    color: "var(--text-muted)",
    border: "1px solid var(--border-strong)",
    borderRadius: 4,
    padding: "0 6px",
  } satisfies CSSProperties,
  pill: { flexShrink: 0 } satisfies CSSProperties,
} as const;
