import type { IconName } from "@devdigest/ui";
import type { MultiRunRunStatus } from "@devdigest/shared/contracts/multi-agent";

/** Icon + colour per status; the text label is always shown too (not colour only). */
export const STATUS_VIEW: Record<MultiRunRunStatus, { icon: IconName; color: string }> = {
  queued: { icon: "Clock", color: "var(--text-muted)" },
  running: { icon: "RefreshCw", color: "var(--accent-text)" },
  done: { icon: "CheckCircle", color: "var(--ok)" },
  failed: { icon: "XCircle", color: "var(--crit)" },
  cancelled: { icon: "AlertTriangle", color: "var(--warn)" },
};
