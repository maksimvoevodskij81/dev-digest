import type { CSSProperties } from "react";

export const s = {
  group: { marginBottom: 16 } as CSSProperties,
  header: {
    position: "sticky",
    top: 0,
    zIndex: 5,
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 12px",
    marginBottom: 8,
    background: "var(--bg, #fff)",
    borderBottom: "1px solid var(--border, #e5e7eb)",
    fontSize: 13,
    fontWeight: 600,
  } as CSSProperties,
  counter: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontWeight: 500,
  } as CSSProperties,
  dot: (color: string): CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: color,
    display: "inline-block",
  }),
  count: { fontWeight: 400, opacity: 0.7 } as CSSProperties,
};
