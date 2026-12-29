import type { CSSProperties } from "react";

/** A light wave that runs over the current step while Mason works. Stands still with "reduce motion". */
export const WAVE: CSSProperties = {
  backgroundImage: "linear-gradient(90deg, var(--accent) 35%, var(--accent-bg) 50%, var(--accent) 65%)",
  backgroundSize: "200% 100%",
  animation: "ddshimmer 1.8s linear infinite",
};

export const s = {
  bar: { display: "flex", gap: 3, marginTop: 7, width: 190, maxWidth: "100%" } as CSSProperties,
  part: (state: "done" | "now" | "ahead", working: boolean): CSSProperties => ({
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: state === "done" ? "var(--ok)" : state === "now" ? "var(--accent)" : "var(--border-strong)",
    transition: "background-color 0.6s ease",
    ...(state === "now" && working && WAVE),
  }),
  // a new step is a new element (`key`), so it plays this once
  label: { display: "inline-block", fontWeight: 600, animation: "ddpop 0.5s ease" } as CSSProperties,
  panel: { padding: 16, border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-surface)", display: "flex", flexDirection: "column", gap: 10 } as CSSProperties,
  line: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", minWidth: 0 } as CSSProperties,
  dot: { width: 10, height: 10, borderRadius: "50%", background: "var(--accent)", animation: "ddpulse 1.6s ease-in-out infinite" } as CSSProperties,
  quiet: { fontSize: 13, color: "var(--text-secondary)" } as CSSProperties,
  done: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4, fontSize: 14 } as CSSProperties,
  check: { color: "var(--ok)" } as CSSProperties,
  count: { marginLeft: 8, fontSize: 12, color: "var(--text-secondary)" } as CSSProperties,
  time: { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as CSSProperties,
};
