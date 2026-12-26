import type React from "react";

const field: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 7,
  border: "1px solid var(--border-strong)",
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
  fontSize: 13,
};

export const s = {
  field,
  textarea: { ...field, resize: "vertical" } as React.CSSProperties,
  label: { display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 } as React.CSSProperties,
  fieldGroup: { marginBottom: 16 } as React.CSSProperties,
  hint: { fontSize: 13 } as React.CSSProperties,
  status: { fontSize: 12 } as React.CSSProperties,
  error: { fontSize: 12, marginTop: 10, color: "var(--crit)" } as React.CSSProperties,
};
