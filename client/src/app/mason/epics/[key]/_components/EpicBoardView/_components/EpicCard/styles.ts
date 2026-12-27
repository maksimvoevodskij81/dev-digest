import type { CSSProperties } from "react";

export const s = {
  card: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    padding: 12,
    border: "1px solid var(--border)",
    borderRadius: 8,
    fontSize: 13,
    overflowWrap: "anywhere",
  } as CSSProperties,
  head: { display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" } as CSSProperties,
  title: { margin: 0, fontSize: 14, fontWeight: 600 } as CSSProperties,
  line: { margin: 0, color: "var(--text-secondary)" } as CSSProperties,
  strong: { margin: 0, color: "var(--text-primary)", fontWeight: 600 } as CSSProperties,
  list: { margin: 0, paddingLeft: 18, color: "var(--text-secondary)" } as CSSProperties,
  label: { margin: 0, fontWeight: 600, color: "var(--text-primary)" } as CSSProperties,
  summary: { cursor: "pointer", color: "var(--text-primary)" } as CSSProperties,
  comment: { margin: "6px 0 0", paddingLeft: 8, borderLeft: "2px solid var(--border)" } as CSSProperties,
  commentText: { margin: "2px 0 0", whiteSpace: "pre-wrap", color: "var(--text-primary)" } as CSSProperties,
  commentHead: { margin: 0, color: "var(--text-secondary)", fontSize: 12 } as CSSProperties,
};
