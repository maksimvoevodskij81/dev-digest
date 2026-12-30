import { MASON_KEY_RE, type MasonBoard, type MasonBoardItem, type MasonClosedTicket, type MasonSkipped, type MasonTicket, type MasonTokens } from "@devdigest/shared/contracts/mason";
import { ApiError } from "@/lib/api";

export type MasonFilter = "all" | "needs";

export type MasonErrorKind =
  | "MASON_NOT_INSTALLED"
  | "MASON_HOME_MISSING"
  | "MASON_TIMEOUT"
  | "MASON_BAD_OUTPUT"
  | "MASON_UNSUPPORTED_SCHEMA"
  | "MASON_BUSY"
  | "MASON_CLI_ERROR"
  | "MASON_ITEM_CLOSED"
  | "MASON_WRITES_DISABLED"
  | "MASON_REFUSED"
  | "not_found"
  | "network_error"
  | "unknown";

const KNOWN_KINDS: readonly MasonErrorKind[] = [
  "MASON_NOT_INSTALLED",
  "MASON_HOME_MISSING",
  "MASON_TIMEOUT",
  "MASON_BAD_OUTPUT",
  "MASON_UNSUPPORTED_SCHEMA",
  "MASON_BUSY",
  "MASON_CLI_ERROR",
  "MASON_ITEM_CLOSED",
  "MASON_WRITES_DISABLED",
  "MASON_REFUSED",
  "not_found",
  "network_error",
];

/** A ticket needs the owner when it has open items or is parked (AC-2). */
export function needsOwner(item: Pick<MasonBoardItem, "openItems" | "park" | "reviewBy">): boolean {
  return (item.openItems > 0 && !item.reviewBy) || item.park !== null;
}

/** The owner sent this PR to review: it waits for his colleagues, not for him, until one of them writes something that may need work. */
export const inReview = (o: MasonTicket["open"][number]): boolean =>
  o.decision?.approval?.state === "waiting" && !o.decision.comments?.some((c) => c.verdict !== "false_positive");

/** Needs-owner tickets first, then by key. Does not mutate the input. */
export function sortBoard(tickets: MasonBoardItem[]): MasonBoardItem[] {
  return [...tickets].sort((a, b) => {
    const na = needsOwner(a) ? 0 : 1;
    const nb = needsOwner(b) ? 0 : 1;
    if (na !== nb) return na - nb;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

export function filterBoard(tickets: MasonBoardItem[], filter: MasonFilter): MasonBoardItem[] {
  return filter === "needs" ? tickets.filter(needsOwner) : tickets;
}

export const OLD_FLOW_REASON = "old-flow";

export interface SplitBoard {
  /** Tickets not in stage `done`. */
  active: MasonBoardItem[];
  /** Tickets in stage `done`. */
  archive: MasonBoardItem[];
  /** Tickets the owner archived, the last one first. */
  closed: MasonClosedTicket[];
  /** Skipped folders with any reason except `old-flow` (warning on Active). */
  skipped: MasonSkipped[];
  /** Skipped folders with reason `old-flow` (collapsed list on Archive). */
  oldFlow: MasonSkipped[];
}

/** Splits the board into the Active and Archive tabs (AC-2, AC-45). Does not mutate the input. */
export function splitBoard(board: Pick<MasonBoard, "tickets" | "skipped" | "closed">): SplitBoard {
  const closed = [...(board.closed ?? [])].sort((a, b) => (a.at < b.at ? 1 : -1));
  return {
    active: board.tickets.filter((t) => t.stage !== "done"),
    archive: board.tickets.filter((t) => t.stage === "done"),
    closed,
    skipped: board.skipped.filter((k) => k.reason !== OLD_FLOW_REASON && !closed.some((c) => c.key === k.key)),
    oldFlow: board.skipped.filter((k) => k.reason === OLD_FLOW_REASON),
  };
}

/** The key in what the owner pasted: a key in any case, or a Jira link. Null when there is none. */
export function parseTicketKey(text: string): string | null {
  const m = /(?:^|\/browse\/|[?&]selectedIssue=)([a-z]+-\d+)(?=$|[/?&#])/i.exec(text.trim());
  return m ? m[1]!.toUpperCase() : null;
}

/** What the work of Mason would cost at API prices, a measure and no bill: `≈ $19`, `≈ $0.50`; `-` when unknown. */
export function formatUsage(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "-";
  return `≈ $${n.toFixed(n < 10 ? 2 : 0)}`;
}

/** `45s`, `6m 12s`, `1h 05m`. */
export function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(sec / 60);
  if (min >= 60) return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
  return min > 0 ? `${min}m ${String(sec % 60).padStart(2, "0")}s` : `${sec}s`;
}

/** Sum of all four token counters; null when the CLI gave none. */
export function totalTokens(tokens: MasonTokens | null | undefined): number | null {
  if (!tokens) return null;
  return tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite;
}

export function masonErrorKind(error: unknown): MasonErrorKind {
  if (error instanceof ApiError && error.code) {
    const hit = KNOWN_KINDS.find((k) => k === error.code);
    if (hit) return hit;
  }
  return "unknown";
}

/** `<base>/browse/<KEY>` for an https Jira base and a valid key; null otherwise (no Jira link then). */
export function jiraIssueUrl(base: string | null | undefined, key: string): string | null {
  if (!base || !MASON_KEY_RE.test(key)) return null;
  try {
    const u = new URL(base);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}/browse/${key}`;
  } catch {
    return null;
  }
}

/** Local date and time of an ISO string from Mason; the raw text when it is not a date. */
export function formatWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** The engine's trap code while a Mason process holds the ticket. */
export const LOCKED = "LOCKED";
export const isMasonWorking = (traps?: { code: string }[]): boolean => traps?.some((x) => x.code === LOCKED) ?? false;

/**
 * The traps the owner must read. Not the lock (the page shows it as working), and not "decided but not applied"
 * when the engine closed every one of those items itself: the owner has nothing to do there.
 */
export function ownerTraps({ traps, decidedNotHandled, engineDecided }: Pick<MasonTicket, "traps" | "decidedNotHandled" | "engineDecided">): MasonTicket["traps"] {
  const byEngine = new Set(engineDecided?.map((d) => d.id));
  const engineOnly = decidedNotHandled.length > 0 && decidedNotHandled.every((id) => byEngine.has(id));
  return traps.filter((x) => x.code !== LOCKED && !(engineOnly && x.code === "RUN_TO_APPLY"));
}
