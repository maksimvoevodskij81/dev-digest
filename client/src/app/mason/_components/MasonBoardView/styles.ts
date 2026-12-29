import type { CSSProperties } from "react";

export const s = {
  toolbar: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } as CSSProperties,
  epics: { display: "flex", gap: 12, flexWrap: "wrap", fontSize: 13.5, color: "var(--text-secondary)" } as CSSProperties,
  tabs: { display: "flex", gap: 2, borderBottom: "1px solid var(--border)" } as CSSProperties,
  tab: (on: boolean): CSSProperties => ({
    padding: "8px 14px",
    border: "none",
    background: "transparent",
    cursor: "pointer",
    fontSize: 14,
    marginBottom: -1,
    fontWeight: on ? 600 : 500,
    color: on ? "var(--text-primary)" : "var(--text-secondary)",
    borderBottom: "2px solid " + (on ? "var(--accent)" : "transparent"),
  }),
  panel: { display: "flex", flexDirection: "column", gap: 16 } as CSSProperties,
  filters: { display: "flex", gap: 8 } as CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13.5 } as CSSProperties,
  th: { textAlign: "left", padding: "12px", borderBottom: "1px solid var(--border)", color: "var(--text-secondary)", fontSize: 12, fontWeight: 600 } as CSSProperties,
  td: { padding: "12px", borderBottom: "1px solid var(--border)", verticalAlign: "top" } as CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline", fontSize: 13.5, fontWeight: 600 } as CSSProperties,
  kind: { marginLeft: 8, fontSize: 12, color: "var(--text-secondary)" } as CSSProperties,
  why: { marginTop: 4, fontSize: 12.5, color: "var(--text-secondary)", overflowWrap: "anywhere" } as CSSProperties,
  skipped: { margin: 0, cursor: "pointer", fontSize: 13, color: "var(--text-secondary)" } as CSSProperties,
  skippedList: { margin: "4px 0 0", paddingLeft: 18 } as CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 8 } as CSSProperties,
};
