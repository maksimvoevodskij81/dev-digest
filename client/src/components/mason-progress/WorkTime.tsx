"use client";

import React from "react";
import { formatDuration } from "@/lib/mason";
import { s } from "./styles";

/** How long Mason worked on a ticket. It counts on while a step runs. */
export function WorkTime({ workMs, workingSince }: { workMs?: number; workingSince?: string }) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!workingSince) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [workingSince]);
  if (workMs === undefined) return <>-</>;
  return <span style={s.time}>{formatDuration(workMs + (workingSince ? Math.max(0, now - Date.parse(workingSince)) : 0))}</span>;
}
