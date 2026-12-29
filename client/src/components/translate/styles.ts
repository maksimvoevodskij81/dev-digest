import type { CSSProperties } from "react";

export const s = {
  icon: { display: "inline-flex", padding: 4, border: 0, borderRadius: 6, background: "transparent", color: "var(--text-muted)", cursor: "pointer" },
  text: { marginTop: 4, padding: "10px 12px", borderRadius: 6, background: "var(--bg-hover)", color: "var(--text-primary)", fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  error: { marginTop: 4, fontSize: 13, color: "var(--crit)", overflowWrap: "anywhere" },
} satisfies Record<string, CSSProperties>;
