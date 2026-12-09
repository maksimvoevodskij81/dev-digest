import type { CSSProperties } from "react";

export const s = {
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16 } satisfies CSSProperties,
  card: {
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    borderRadius: 10,
    padding: "16px 20px",
  } satisfies CSSProperties,
  label: { fontSize: 11, letterSpacing: "0.08em", color: "var(--text-secondary)", fontWeight: 600 } satisfies CSSProperties,
  value: { fontSize: 32, fontWeight: 700, marginTop: 10, display: "flex", alignItems: "baseline", gap: 10 } satisfies CSSProperties,
  delta: (tone: "up" | "down" | "flat"): CSSProperties => ({
    fontSize: 13,
    fontWeight: 600,
    color: tone === "up" ? "var(--success, #10b981)" : tone === "down" ? "var(--crit)" : "var(--text-secondary)",
  }),
  alert: {
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    borderRadius: 8,
    padding: "12px 16px",
    fontSize: 14,
    fontWeight: 600,
  } satisfies CSSProperties,
  alerts: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
} as const;
