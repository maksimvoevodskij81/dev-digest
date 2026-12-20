import type { CSSProperties } from "react";

export const s = {
  page: { padding: 24, display: "flex", flexDirection: "column", gap: 16 } as CSSProperties,
  head: { display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" } as CSSProperties,
  title: { margin: 0, fontSize: 20 } as CSSProperties,
  subtitle: { margin: 0, color: "var(--text-secondary)" } as CSSProperties,
  toolbar: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } as CSSProperties,
  filters: { display: "flex", gap: 8 } as CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13.5 } as CSSProperties,
  th: { textAlign: "left", padding: "8px 10px", borderBottom: "1px solid var(--border)", color: "var(--text-secondary)", fontWeight: 600 } as CSSProperties,
  td: { padding: "8px 10px", borderBottom: "1px solid var(--border)", verticalAlign: "top" } as CSSProperties,
  badge: { marginLeft: 8, padding: "1px 6px", borderRadius: 4, fontSize: 11.5, fontWeight: 700, border: "1px solid currentColor", color: "var(--text-primary)" } as CSSProperties,
  skipped: { margin: 0, fontSize: 13, color: "var(--text-secondary)" } as CSSProperties,
  skippedList: { margin: "4px 0 0", paddingLeft: 18 } as CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 8 } as CSSProperties,
};
