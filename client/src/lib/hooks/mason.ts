/* hooks/mason.ts — Mason cockpit queries (board, ticket, epic board, inbox, runs) and the decide / cancel actions.
   Each read polls every 30 s (board and ticket every 5 s while Mason works), stops polling in the error state, keeps one request in flight
   and never toasts (the page shows MasonErrorState instead). */
"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient, type Query } from "@tanstack/react-query";
import { useUpdateSettings } from "./core";
import { api } from "../api";
import {
  MASON_KEY_RE,
  type MasonBoard,
  type MasonDecision,
  type MasonDecisionResult,
  type MasonEpicBoard,
  type MasonInbox,
  type MasonPeek,
  type MasonPrDecisionBody,
  type MasonRuns,
  type MasonTestBody,
  type MasonTicket,
  type MasonTicketAction,
  type MasonTranslation,
} from "@devdigest/shared/contracts/mason.js";

export const MASON_POLL_MS = 30_000;
const RUN_POLL_MS = 2_000;
/** While Mason works on a ticket, so a new step shows soon. The server reads the CLI at most every 10 s. */
const WORK_POLL_MS = 5_000;

/** Own root `["mason", ...]`: Part A `["reviews", ...]` invalidation never touches these. */
export const masonKeys = {
  board: ["mason", "board"] as const,
  ticket: (key: string) => ["mason", "ticket", key] as const,
  epic: (key: string) => ["mason", "epic", key] as const,
  peek: (key: string) => ["mason-peek", key] as const,
  inbox: ["mason", "inbox"] as const,
  runs: ["mason-runs"] as const,
  notStarted: ["mason-not-started"] as const,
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
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: masonKeys.board,
    queryFn: () => api.get<MasonBoard>("/mason/board"),
    ...POLL_OPTIONS,
    // A ticket that was just started gets its row as soon as Mason has written it.
    refetchInterval: (query: Query<MasonBoard>) => {
      const jobs = qc.getQueryData<MasonRuns>(masonKeys.runs)?.jobs ?? [];
      const waiting = jobs.some((j) => j.state === "running" && !query.state.data?.tickets.some((x) => x.key === j.key));
      if (query.state.status === "error") return false;
      if (waiting) return RUN_POLL_MS;
      // a run that has just begun has no `workingSince` yet
      const works = jobs.some((j) => j.state === "running") || query.state.data?.tickets.some((x) => x.workingSince);
      return works ? WORK_POLL_MS : MASON_POLL_MS;
    },
  });
  // cancelRefetch: false keeps the running request instead of starting a second one.
  return { ...q, refresh: () => q.refetch({ cancelRefetch: false }) };
}

export function useMasonTicket(key: string) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: masonKeys.ticket(key),
    queryFn: () => api.get<MasonTicket>(`/mason/tickets/${key}`),
    enabled: MASON_KEY_RE.test(key),
    ...POLL_OPTIONS,
    refetchInterval: (query: Query<MasonTicket>) => {
      const works =
        qc.getQueryData<MasonRuns>(masonKeys.runs)?.jobs.some((j) => j.key === key && j.state === "running") ||
        qc.getQueryData<MasonBoard>(masonKeys.board)?.tickets.some((x) => x.key === key && x.workingSince);
      return works && query.state.status !== "error" ? WORK_POLL_MS : pollInterval(query);
    },
  });
  return { ...q, refresh: () => q.refetch({ cancelRefetch: false }) };
}

export function useMasonEpicBoard(key: string) {
  const q = useQuery({
    queryKey: masonKeys.epic(key),
    queryFn: () => api.get<MasonEpicBoard>(`/mason/epics/${key}`),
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

/** Runs started from this page and the on/off switch. Polls fast only while something runs. */
export function useMasonRuns() {
  return useQuery({
    queryKey: masonKeys.runs,
    queryFn: () => api.get<MasonRuns>("/mason/runs"),
    ...POLL_OPTIONS,
    refetchInterval: (query: Query<MasonRuns>) =>
      query.state.data?.jobs.some((j) => j.state === "running") ? RUN_POLL_MS : pollInterval(query),
  });
}

/** A run that ended has changed the ticket: read the pages again. Use once per page, each use sends its own requests. */
export function useRefreshWhenRunEnds(jobs: MasonRuns["jobs"]) {
  const qc = useQueryClient();
  const running = jobs.filter((j) => j.state === "running").length;
  const before = useRef(running);
  useEffect(() => {
    if (running < before.current) void qc.invalidateQueries({ queryKey: ["mason"] });
    before.current = running;
  }, [running, qc]);
}

function useRefreshMason() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["mason"] });
    void qc.invalidateQueries({ queryKey: masonKeys.runs });
  };
}

/** Approve or reject one item; the server then starts `run`. Never retried. */
export function useDecideMason(
  ticketKey: string,
  onNotStarted: (why: NonNullable<MasonDecisionResult["notStarted"]>) => void,
) {
  const refresh = useRefreshMason();
  return useMutation({
    mutationFn: (d: MasonDecision) => api.post<MasonDecisionResult>(`/mason/tickets/${ticketKey}/decide`, d),
    // Here and not in `mutate`: the card can be gone from the page before the answer comes.
    onSuccess: (r) => {
      if (r.notStarted) onNotStarted(r.notStarted);
    },
    // Also after an error: a timed out command may have finished.
    onSettled: refresh,
  });
}

/** Merge, finish or recheck of a green PR. Merge and finish then start `run`. Never retried. */
export function usePrDecisionMason(
  ticketKey: string,
  onNotStarted: (why: NonNullable<MasonDecisionResult["notStarted"]>) => void,
) {
  const refresh = useRefreshMason();
  return useMutation({
    mutationFn: (b: MasonPrDecisionBody) => api.post<MasonDecisionResult>(`/mason/tickets/${ticketKey}/pr-decision`, b),
    onSuccess: (r) => {
      if (r.notStarted) onNotStarted(r.notStarted);
    },
    // Also after a refusal: an old sha means the page must read the new decision.
    onSettled: refresh,
  });
}

/** API checks of one child on the test environment. The result comes with the ticket when the job ends. Never retried. */
export function useTestMason(ticketKey: string) {
  const refresh = useRefreshMason();
  return useMutation({
    mutationFn: (b: MasonTestBody) => api.post<MasonDecisionResult>(`/mason/tickets/${ticketKey}/test`, b),
    onSettled: refresh,
  });
}

export function useCancelMasonRun() {
  const refresh = useRefreshMason();
  return useMutation({
    mutationFn: (ticketKey: string) => api.post<MasonRuns>(`/mason/tickets/${ticketKey}/cancel`),
    onSettled: refresh,
  });
}

/** The Jira ticket behind a key, before it is started. One Jira read, never polled. */
export function useMasonPeek(key: string | null) {
  return useQuery({
    queryKey: masonKeys.peek(key ?? ""),
    queryFn: () => api.get<MasonPeek>(`/mason/tickets/${key}/peek`),
    enabled: key !== null,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    meta: { silentError: true },
  });
}

/** Start, archive, restore, continue or start over. Start, continue and start over then run the ticket. Never retried. */
export function useMasonTicketAction(onDone?: () => void) {
  const qc = useQueryClient();
  const refresh = useRefreshMason();
  return useMutation({
    mutationFn: ({ key, action }: { key: string } & MasonTicketAction) =>
      api.post<MasonDecisionResult>(`/mason/tickets/${key}/action`, { action }),
    onMutate: () => void qc.setQueryData(masonKeys.notStarted, null),
    // Here and not in `mutate`: a reset ticket can leave the page before the answer comes.
    onSuccess: (r, { key, action }) => {
      if (r.notStarted) qc.setQueryData(masonKeys.notStarted, { key, action, why: r.notStarted });
      onDone?.();
    },
    onSettled: refresh,
  });
}

type NotStarted = { key: string; why: NonNullable<MasonDecisionResult["notStarted"]> } & MasonTicketAction;

/** The ticket that Start over or Continue did move but could not run, until the next action. */
export function useMasonNotStarted(): NotStarted | null {
  return useQuery<NotStarted | null>({ queryKey: masonKeys.notStarted, queryFn: () => null, enabled: false, initialData: null }).data;
}

/** A text explained in Russian. The server keeps the answer, so asking for the same text again is free. */
export function useTranslation(text: string, enabled: boolean) {
  return useQuery({
    queryKey: ["mason", "translation", text],
    queryFn: () => api.post<MasonTranslation>("/mason/translate", { text }),
    enabled,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    meta: { silentError: true },
  });
}

/** Turns every button that writes on or off. */
export function useMasonWritesSwitch() {
  const qc = useQueryClient();
  const settings = useUpdateSettings();
  return (on: boolean) =>
    settings.mutate({ mason_writes_enabled: on }, { onSuccess: () => qc.invalidateQueries({ queryKey: masonKeys.runs }) });
}

/** Open decisions for the menu badge, on every page: a slow poll, and no retry on each page change where Mason is not installed. */
export function useMasonInboxCount(): number | undefined {
  return useQuery({
    queryKey: masonKeys.inbox,
    queryFn: () => api.get<MasonInbox>("/mason/inbox"),
    ...POLL_OPTIONS,
    refetchInterval: (q) => (q.state.status === "error" ? false : 5 * 60_000),
    staleTime: 60_000,
    retryOnMount: false,
    refetchOnWindowFocus: false,
  }).data?.items.length;
}
