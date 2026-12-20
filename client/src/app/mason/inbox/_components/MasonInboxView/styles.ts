import type { CSSProperties } from "react";

export const s = {
  page: { padding: 24, display: "flex", flexDirection: "column", gap: 16 } as CSSProperties,
  header: { display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" } as CSSProperties,
  title: { margin: 0, fontSize: 20 } as CSSProperties,
  subtitle: { margin: 0, color: "var(--text-secondary)" } as CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 } as CSSProperties,
};
