/** Badge colours by meaning. The text always says the status too: never colour alone. */
export const TONE = {
  ok: { color: "var(--ok)", bg: "var(--ok-bg)" },
  warn: { color: "var(--warn)", bg: "var(--warn-bg)" },
  crit: { color: "var(--crit)", bg: "var(--crit-bg)" },
  accent: { color: "var(--accent-text)", bg: "var(--accent-bg)" },
  neutral: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
} as const;
