import type { CSSProperties } from "react";

/** Co-located styles for SettingsWorkProfile. */
export const s = {
  wrap: { maxWidth: 640 } satisfies CSSProperties,
  row: { marginBottom: 18 } satisfies CSSProperties,
  error: { marginTop: 6, fontSize: 13, color: "var(--danger, #e5484d)" } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 12, marginTop: 10 } satisfies CSSProperties,
  saved: { fontSize: 13, color: "var(--ok)" } satisfies CSSProperties,
  groupTitle: { margin: "24px 0 4px", fontSize: 15, fontWeight: 600 } satisfies CSSProperties,
  groupNote: { marginBottom: 12, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  note: {
    display: "flex",
    gap: 10,
    marginTop: 8,
    padding: "12px 16px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    fontSize: 13,
    color: "var(--text-muted)",
    lineHeight: 1.5,
  } satisfies CSSProperties,
  noteIcon: { flexShrink: 0, marginTop: 1 } satisfies CSSProperties,
} as const;
