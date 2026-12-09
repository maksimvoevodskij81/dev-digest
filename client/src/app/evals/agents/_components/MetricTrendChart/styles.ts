import type { CSSProperties } from "react";

export const SERIES = [
  { key: "recall", legend: "recall", color: "var(--accent)", dash: undefined },
  { key: "precision", legend: "precision", color: "var(--ok)", dash: "6 3" },
  { key: "grounding_pass_rate", legend: "citation", color: "var(--warn)", dash: "2 3" },
] as const;

export const s = {
  wrap: { position: "relative", background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 10, padding: 20 } satisfies CSSProperties,
  head: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 } satisfies CSSProperties,
  title: { fontSize: 12, letterSpacing: "0.08em", fontWeight: 600, color: "var(--text-secondary)", textTransform: "uppercase" } satisfies CSSProperties,
  legend: { display: "flex", gap: 16, fontSize: 13 } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  swatch: (color: string): CSSProperties => ({ width: 14, height: 3, background: color, display: "inline-block", borderRadius: 2 }),
  warning: { border: "1px solid var(--warn)", background: "var(--warn-bg)", borderRadius: 8, padding: "8px 12px", fontSize: 13, marginBottom: 12 } satisfies CSSProperties,
  svg: { width: "100%", height: "auto", display: "block" } satisfies CSSProperties,
  tooltip: (left: number): CSSProperties => ({
    position: "absolute", top: 56, left: `${left}%`, transform: "translateX(-50%)", zIndex: 5, pointerEvents: "none",
    background: "var(--bg-elevated, var(--bg-surface))", border: "1px solid var(--border)", borderRadius: 8,
    padding: "8px 12px", fontSize: 12, boxShadow: "var(--shadow-modal)", minWidth: 190,
  }),
  tipRow: { display: "flex", justifyContent: "space-between", gap: 16 } satisfies CSSProperties,
  srOnly: { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" } satisfies CSSProperties,
} as const;
