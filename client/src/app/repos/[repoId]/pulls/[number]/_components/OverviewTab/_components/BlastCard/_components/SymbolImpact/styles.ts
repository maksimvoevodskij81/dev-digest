import type { CSSProperties } from "react";

export const s = {
  name: { fontSize: 14, fontWeight: 700, fontFamily: "var(--font-mono, monospace)", color: "var(--text-primary)" } satisfies CSSProperties,
  count: { fontSize: 12, color: "var(--text-muted)", marginLeft: 8 } satisfies CSSProperties,
  callers: { listStyle: "none", margin: "6px 0 0", padding: "0 0 0 14px", display: "flex", flexDirection: "column", gap: 3 } satisfies CSSProperties,
  caller: { display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 10, minWidth: 0 } satisfies CSSProperties,
  tests: { margin: "6px 0 0 14px" } satisfies CSSProperties,
  testsSummary: { fontSize: 12.5, color: "var(--text-secondary)", cursor: "pointer" } satisfies CSSProperties,
  link: { overflowWrap: "anywhere", fontSize: 13, fontFamily: "var(--font-mono, monospace)", color: "var(--accent, var(--text-secondary))" } satisfies CSSProperties,
  callerName: { fontSize: 12, color: "var(--text-secondary)", minWidth: 0, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } satisfies CSSProperties,
  chipRow: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, margin: "6px 0 0 14px" } satisfies CSSProperties,
  chipLabel: { fontSize: 11, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--text-muted)" } satisfies CSSProperties,
  chip: {
    fontSize: 12,
    fontFamily: "var(--font-mono, monospace)",
    padding: "1px 8px",
    borderRadius: 10,
    border: "1px solid var(--border)",
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
} as const;
