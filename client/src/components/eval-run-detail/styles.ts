import type { CSSProperties } from "react";

export const s = {
  meta: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, margin: "16px 0" } satisfies CSSProperties,
  metaLabel: { fontSize: 11, color: "var(--text-secondary)", letterSpacing: "0.06em" } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 12 } satisfies CSSProperties,
  th: { textAlign: "left", padding: "8px 10px", fontSize: 11, color: "var(--text-secondary)", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  td: { padding: "8px 10px", borderBottom: "1px solid var(--border)", verticalAlign: "top" } satisfies CSSProperties,
  err: { color: "var(--crit)", fontSize: 12 } satisfies CSSProperties,
  note: { fontSize: 12, color: "var(--text-secondary)", marginTop: 6 } satisfies CSSProperties,
  warn: { fontSize: 12, color: "var(--warn)", marginTop: 6 } satisfies CSSProperties,
  h3: { fontSize: 13, fontWeight: 600, margin: "20px 0 4px" } satisfies CSSProperties,
  link: { background: "none", border: "none", padding: 0, color: "inherit", font: "inherit", cursor: "pointer", textDecoration: "underline" } satisfies CSSProperties,
  sideBySide: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 } satisfies CSSProperties,
} as const;
