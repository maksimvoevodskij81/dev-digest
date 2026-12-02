import type { CSSProperties } from "react";
import { PR_HEADER_HEIGHT_VAR } from "../../../PrDetailHeader/constants";

export const s = {
  group: { marginBottom: 16 } as CSSProperties,
  header: {
    position: "sticky",
    // Stick right under the sticky PR header (its height is published by PrDetailHeader).
    top: `var(${PR_HEADER_HEIGHT_VAR}, 0px)`,
    zIndex: 5,
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 12px",
    marginBottom: 8,
    background: "var(--bg-primary)",
    color: "var(--text-primary)",
    borderBottom: "1px solid var(--border)",
    fontSize: 13,
    fontWeight: 600,
  } as CSSProperties,
  counter: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontWeight: 500,
  } as CSSProperties,
  dot: (color: string): CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: color,
    display: "inline-block",
  }),
  count: { fontWeight: 400, opacity: 0.7 } as CSSProperties,
};
