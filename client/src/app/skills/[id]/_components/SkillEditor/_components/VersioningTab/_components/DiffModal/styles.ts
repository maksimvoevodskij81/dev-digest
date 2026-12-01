import type { CSSProperties } from "react";
import type { DiffLine } from "../../helpers";

const LINE_BG: Record<DiffLine["kind"], string> = {
  same: "transparent",
  add: "var(--ok-bg)",
  del: "var(--crit-bg)",
};
const LINE_FG: Record<DiffLine["kind"], string> = {
  same: "var(--text-secondary)",
  add: "var(--ok)",
  del: "var(--crit)",
};

export const s = {
  footer: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  close: { marginLeft: "auto" } satisfies CSSProperties,
  same: { padding: 24, fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  pre: { margin: 0, padding: "8px 0", fontSize: 12.5, lineHeight: 1.6 } satisfies CSSProperties,
  line: (kind: DiffLine["kind"]): CSSProperties => ({
    display: "grid",
    gridTemplateColumns: "40px 40px 18px 1fr",
    background: LINE_BG[kind],
    color: LINE_FG[kind],
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    paddingRight: 16,
  }),
  no: { textAlign: "right", paddingRight: 8, color: "var(--text-muted)", userSelect: "none" } satisfies CSSProperties,
  sign: { userSelect: "none" } satisfies CSSProperties,
} as const;
