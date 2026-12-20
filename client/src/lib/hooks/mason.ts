/* hooks/mason.ts — read-only Mason cockpit queries (board, ticket, inbox).
   Each polls every 30 s, stops polling in the error state, keeps one request in flight
   and never toasts (the page shows MasonErrorState instead). */
"use client";

import { useQuery, type Query } from "@tanstack/react-query";
import { api } from "../api";
import {
  MASON_KEY_RE,
  type MasonBoard,
  type MasonInbox,
  type MasonTicket,
} from "@devdigest/shared/contracts/mason.js";

export const MASON_POLL_MS = 30_000;

/** Own root `["mason", ...]`: Part A `["reviews", ...]` invalidation never touches these. */
export const masonKeys = {
  board: ["mason", "board"] as const,
  ticket: (key: string) => ["mason", "ticket", key] as const,
  inbox: ["mason", "inbox"] as const,
};

/** A failing CLI is not polled; the page has a Retry button. */
function pollInterval(q: Query<any, any, any, any>): number | false {
  return q.state.status === "error" ? false : MASON_POLL_MS;
}

const POLL_OPTIONS = {
  refetchInterval: pollInterval,
  refetchIntervalInBackground: false,
  staleTime: 0,
  retry: false,
  meta: { silentError: true },
} as const;

export function useMasonBoard() {
  const q = useQuery({
    queryKey: masonKeys.board,
    queryFn: () => api.get<MasonBoard>("/mason/board"),
    ...POLL_OPTIONS,
  });
  // cancelRefetch: false keeps the running request instead of starting a second one.
  return { ...q, refresh: () => q.refetch({ cancelRefetch: false }) };
}

export function useMasonTicket(key: string) {
  const q = useQuery({
    queryKey: masonKeys.ticket(key),
    queryFn: () => api.get<MasonTicket>(`/mason/tickets/${key}`),
    enabled: MASON_KEY_RE.test(key),
    ...POLL_OPTIONS,
  });
  return { ...q, refresh: () => q.refetch({ cancelRefetch: false }) };
}

export function useMasonInbox() {
  const q = useQuery({
    queryKey: masonKeys.inbox,
    queryFn: () => api.get<MasonInbox>("/mason/inbox"),
    ...POLL_OPTIONS,
  });
  return { ...q, refresh: () => q.refetch({ cancelRefetch: false }) };
}
