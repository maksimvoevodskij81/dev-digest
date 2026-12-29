import type { CSSProperties } from "react";

export const s = {
  bar: { display: "flex", gap: 3, marginTop: 7, width: 190, maxWidth: "100%" } as CSSProperties,
  part: (state: "done" | "now" | "ahead", working: boolean): CSSProperties => ({
    flex: 1,
    height: 6,
    borderRadius: 3,
    background: state === "done" ? "var(--ok)" : state === "now" ? "var(--accent)" : "var(--border-strong)",
    transition: "background-color 0.6s ease",
    ...(state === "now" && working && { animation: "ddpulse 1.6s ease-in-out infinite" }),
  }),
  // a new step is a new element (`key`), so it plays this once
  label: { display: "inline-block", fontWeight: 600, animation: "ddpop 0.5s ease" } as CSSProperties,
  count: { marginLeft: 8, fontSize: 12, color: "var(--text-secondary)" } as CSSProperties,
  time: { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as CSSProperties,
};
