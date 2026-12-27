import type { CSSProperties } from "react";

export const s = {
  page: { padding: 24, display: "flex", flexDirection: "column", gap: 16 } as CSSProperties,
  header: { display: "flex", flexDirection: "column", gap: 6 } as CSSProperties,
  title: { margin: 0, fontSize: 20 } as CSSProperties,
  line: { margin: 0, color: "var(--text-secondary)", fontSize: 13.5 } as CSSProperties,
  strong: { margin: 0, color: "var(--text-primary)", fontSize: 13.5, fontWeight: 600 } as CSSProperties,
  alert: { margin: 0, padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" } as CSSProperties,
  // Seven columns do not fit a small screen: the region scrolls sideways and can be focused.
  scroll: { overflowX: "auto", paddingBottom: 8 } as CSSProperties,
  columns: { display: "flex", gap: 12, alignItems: "flex-start", minWidth: "min-content" } as CSSProperties,
  column: { flex: "0 0 280px", display: "flex", flexDirection: "column", gap: 8 } as CSSProperties,
  columnTitle: { margin: 0, fontSize: 14, fontWeight: 700, color: "var(--text-primary)" } as CSSProperties,
  cards: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } as CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 8 } as CSSProperties,
};
