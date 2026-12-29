import type { CSSProperties } from "react";

export const s = {
  page: { padding: "24px 32px 44px", display: "flex", flexDirection: "column", gap: 16 } as CSSProperties,
  // Links look like links: the other page text is plain, so colour and underline mark them.
  link: { color: "var(--accent-text)", textDecoration: "underline", textUnderlineOffset: 2 } as CSSProperties,
  header: { display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "flex-start" } as CSSProperties,
  headerMain: { display: "flex", flexDirection: "column", gap: 4, minWidth: 280, flex: "1 1 480px" } as CSSProperties,
  headerSide: { display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end" } as CSSProperties,
  title: { margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" } as CSSProperties,
  line: { margin: 0, color: "var(--text-secondary)", fontSize: 13.5 } as CSSProperties,
  strong: { margin: 0, color: "var(--text-primary)", fontSize: 13.5, fontWeight: 600 } as CSSProperties,
  stale: { margin: 0, fontSize: 13.5, fontWeight: 600, color: "var(--text-primary)" } as CSSProperties,
  // Seven columns can be wider than a small screen: the region scrolls sideways and can be focused.
  scroll: { overflowX: "auto", paddingBottom: 8 } as CSSProperties,
  columns: { display: "flex", gap: 12, alignItems: "flex-start", minWidth: "min-content" } as CSSProperties,
  // A column with cards grows from 220px; an empty one is only its header and count.
  column: (empty: boolean): CSSProperties => ({
    flex: empty ? "0 0 100px" : "1 1 220px",
    minWidth: empty ? 100 : 220,
    display: "flex",
    flexDirection: "column",
    gap: 8,
  }),
  columnTitle: { margin: 0, fontSize: 14, fontWeight: 700, color: "var(--text-primary)" } as CSSProperties,
  cards: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } as CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 8 } as CSSProperties,
};
