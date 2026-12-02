import type { CSSProperties } from "react";

export const s = {
  page: { padding: "24px 32px 44px", maxWidth: 1100, margin: "0 auto" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  scanning: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "12px 14px",
    marginBottom: 14,
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    fontSize: 13.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  spin: { animation: "ddspin 1s linear infinite", color: "var(--accent)", flexShrink: 0 } satisfies CSSProperties,
  scanningTitle: { fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  created: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    marginBottom: 14,
    borderRadius: 8,
    border: "1px solid var(--ok)",
    background: "var(--ok-bg)",
    fontSize: 13.5,
  } satisfies CSSProperties,
  createdText: { flex: 1 } satisfies CSSProperties,
  link: { color: "var(--accent-text)", fontWeight: 600 } satisfies CSSProperties,
} as const;
