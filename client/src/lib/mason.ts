import type { MasonBoardItem, MasonTokens } from "@devdigest/shared/contracts/mason";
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
  "not_found",
  "network_error",
];

/** A ticket needs the owner when it has open items or is parked (AC-2). */
export function needsOwner(item: Pick<MasonBoardItem, "openItems" | "park">): boolean {
  return item.openItems > 0 || item.park !== null;
}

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

/** `$0.50`; `-` when unknown. */
export function formatUsd(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "-";
  return `$${n.toFixed(2)}`;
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
