/* Fold — a closed-by-default block whose open/closed choice is remembered in localStorage
   (one choice per `id`, for all pull requests). Children are rendered only while open. */
"use client";

import React from "react";
import { Icon } from "@devdigest/ui";
import { readOpen, writeOpen } from "./helpers";
import { s } from "./styles";

export function Fold({ id, summary, children }: { id: string; summary: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(() => readOpen(id));
  const toggle = () => {
    writeOpen(id, !open);
    setOpen(!open);
  };
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={toggle} style={s.summary}>
        {open ? <Icon.ChevronDown size={13} /> : <Icon.ChevronRight size={13} />}
        {summary}
      </button>
      {open && <div style={s.body}>{children}</div>}
    </div>
  );
}
