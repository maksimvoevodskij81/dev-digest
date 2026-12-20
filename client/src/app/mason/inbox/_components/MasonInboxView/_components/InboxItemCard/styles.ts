import type { CSSProperties } from "react";

export const s = {
  card: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    padding: 12,
    border: "1px solid var(--border)",
    borderRadius: 8,
  } as CSSProperties,
  title: { fontSize: 14, fontWeight: 700, color: "var(--text-primary)", overflowWrap: "anywhere" } as CSSProperties,
  meta: { display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12.5, color: "var(--text-secondary)" } as CSSProperties,
  label: { fontWeight: 600 } as CSSProperties,
  sub: { margin: 0, paddingLeft: 18, fontSize: 13, overflowWrap: "anywhere" } as CSSProperties,
};
