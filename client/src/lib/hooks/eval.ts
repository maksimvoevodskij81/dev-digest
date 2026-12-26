/* hooks/eval.ts — React Query hooks for the L06 eval pipeline: cases, runs,
   overview, compare, promote, dashboard. Every key starts with
   ["eval", WORKSPACE_KEY] so one prefix invalidates the whole feature. */
"use client";

import { useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import { skillKeys } from "./skills";
import type { EvalOwnerKind } from "@devdigest/shared/contracts/knowledge";
import type {
  EvalCaseDetail,
  EvalCaseDraftResponse,
  EvalCaseSaveInput,
  EvalBatch,
  EvalCompareView,
  EvalOwnerOverview,
  EvalPromoteResult,
  EvalRunAllPlan,
  EvalRunAllResult,
  EvalRunCreateInput,
  EvalRunDetail,
  EvalRunEstimate,
  EvalRunSummary,
  EvalWorkspaceDashboard,
} from "@devdigest/shared/contracts/eval-pipeline";

/** Single workspace today (no workspace id on the client). Replace when workspaces arrive. */
export const WORKSPACE_KEY = "local";

export type EvalOverviewDays = 7 | 30 | 90 | "all";
export const EVAL_POLL_MS = 2_000;
/** Poll interval of the current batch while no batch is active (discovers a batch started elsewhere). */
export const EVAL_BATCH_IDLE_POLL_MS = 5_000;

/** Shared query keys. */
export const evalKeys = {
  all: ["eval", WORKSPACE_KEY] as const,
  cases: (kind: EvalOwnerKind, id: string | null | undefined) =>
    ["eval", WORKSPACE_KEY, "cases", kind, id] as const,
  casesAll: ["eval", WORKSPACE_KEY, "cases"] as const,
  case: (id: string | null | undefined) => ["eval", WORKSPACE_KEY, "case", id] as const,
  caseAll: ["eval", WORKSPACE_KEY, "case"] as const,
  draft: (findingId: string | null | undefined, owner?: EvalDraftOwner | null) =>
    owner
      ? (["eval", WORKSPACE_KEY, "draft", findingId, owner.kind, owner.id] as const)
      : (["eval", WORKSPACE_KEY, "draft", findingId] as const),
  active: ["eval", WORKSPACE_KEY, "active"] as const,
  run: (id: string | null | undefined) => ["eval", WORKSPACE_KEY, "run", id] as const,
  overview: (kind: EvalOwnerKind, id: string | null | undefined, days?: EvalOverviewDays) =>
    days === undefined
      ? (["eval", WORKSPACE_KEY, "overview", kind, id] as const)
      : (["eval", WORKSPACE_KEY, "overview", kind, id, days] as const),
  compare: (base: string | null | undefined, head: string | null | undefined) =>
    ["eval", WORKSPACE_KEY, "compare", base, head] as const,
  dashboard: ["eval", WORKSPACE_KEY, "dashboard"] as const,
  estimate: (kind: EvalOwnerKind, id: string | null | undefined, params: EvalEstimateParams) =>
    ["eval", WORKSPACE_KEY, "estimate", kind, id, normalizeEstimateParams(params)] as const,
  runAllPlan: ["eval", WORKSPACE_KEY, "run-all-plan"] as const,
  currentBatch: ["eval", WORKSPACE_KEY, "batch", "current"] as const,
  batch: (id: string | null | undefined) => ["eval", WORKSPACE_KEY, "batch", id] as const,
};

/** Owner picked by the user for an external finding (it has no agent of its own). */
export interface EvalDraftOwner {
  kind: EvalOwnerKind;
  id: string;
}

export interface EvalEstimateParams {
  trials: number;
  case_ids?: string[];
  host_agent_id?: string;
}

function normalizeEstimateParams(p: EvalEstimateParams) {
  return {
    trials: p.trials,
    case_ids: p.case_ids && p.case_ids.length > 0 ? [...p.case_ids].sort() : null,
    host_agent_id: p.host_agent_id ?? null,
  };
}

/** `?trials=2&case_ids=a,b&host_agent_id=h` (only the params that are set). */
export function estimateQueryString(p: EvalEstimateParams): string {
  const q = new URLSearchParams();
  q.set("trials", String(p.trials));
  if (p.case_ids && p.case_ids.length > 0) q.set("case_ids", p.case_ids.join(","));
  if (p.host_agent_id) q.set("host_agent_id", p.host_agent_id);
  return `?${q.toString()}`;
}

export interface TerminalTransition {
  owner_kind: EvalOwnerKind;
  owner_id: string;
  run_id: string;
}

const TERMINAL = new Set(["done", "partial", "failed"]);

/** Pure: runs of `next` that are terminal now and were known and non-terminal in `prev`.
 *  No `prev` (first load / discovery) or a different batch -> nothing. */
export function terminalTransitions(
  prev: EvalBatch | null | undefined,
  next: EvalBatch | null | undefined,
): TerminalTransition[] {
  if (!prev || !next || prev.batch_id !== next.batch_id) return [];
  const before = new Map(prev.runs.map((r) => [r.id, r.status]));
  const out: TerminalTransition[] = [];
  for (const r of next.runs) {
    const was = before.get(r.id);
    if (was === undefined || TERMINAL.has(was) || !TERMINAL.has(r.status)) continue;
    out.push({ owner_kind: r.owner_kind, owner_id: r.owner_id, run_id: r.id });
  }
  return out;
}

/** Poll interval for the current batch: fast while active, slow otherwise. */
export function currentBatchPollMs(batch: EvalBatch | null | undefined): number {
  return batch?.active ? EVAL_POLL_MS : EVAL_BATCH_IDLE_POLL_MS;
}

function invalidateTerminalOwner(qc: QueryClient, t: TerminalTransition) {
  invalidateOwner(qc, t.owner_kind, t.owner_id); // overview (incl. history), cases, case details, dashboard
  qc.invalidateQueries({ queryKey: evalKeys.run(t.run_id) });
}

const ownerPath = (kind: EvalOwnerKind) => (kind === "agent" ? "agents" : "skills");

/** `code` of a failed start (e.g. missing_api_key, no_active_cases, run_active) or undefined. */
export function evalErrorCode(err: unknown): string | undefined {
  return err instanceof ApiError ? err.code : undefined;
}

function invalidateOwner(qc: QueryClient, kind: EvalOwnerKind, id: string) {
  qc.invalidateQueries({ queryKey: evalKeys.overview(kind, id) });
  qc.invalidateQueries({ queryKey: evalKeys.cases(kind, id) });
  qc.invalidateQueries({ queryKey: evalKeys.caseAll });
  qc.invalidateQueries({ queryKey: evalKeys.dashboard });
}

// ---- Cases -----------------------------------------------------------------
export function useEvalCases(kind: EvalOwnerKind, id: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.cases(kind, id),
    queryFn: () => api.get<EvalCaseDetail[]>(`/${ownerPath(kind)}/${id}/eval-cases`),
    enabled: !!id,
  });
}

export function useEvalCase(id: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.case(id),
    queryFn: () => api.get<EvalCaseDetail>(`/eval-cases/${id}`),
    enabled: !!id,
  });
}

export function useEvalDraft(
  findingId: string | null | undefined,
  enabled: boolean,
  owner?: EvalDraftOwner | null,
) {
  return useQuery({
    queryKey: evalKeys.draft(findingId, owner),
    queryFn: () => {
      const q = owner ? `?owner_kind=${encodeURIComponent(owner.kind)}&owner_id=${encodeURIComponent(owner.id)}` : "";
      return api.get<EvalCaseDraftResponse>(`/findings/${findingId}/eval-draft${q}`);
    },
    enabled: enabled && !!findingId,
    staleTime: 0,
    gcTime: 0, // a preview is tied to the PR head at the time; never reuse an old one
  });
}

export function useSaveEvalCase(kind: EvalOwnerKind, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: EvalCaseSaveInput) =>
      api.post<EvalCaseDetail>(`/${ownerPath(kind)}/${id}/eval-cases`, input),
    onSuccess: () => {
      invalidateOwner(qc, kind, id);
      // the finding now has an eval case: refresh finding links (["reviews", prId, "links"])
      qc.invalidateQueries({ queryKey: ["reviews"], predicate: (q) => q.queryKey[2] === "links" });
    },
  });
}

export function useUpdateEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; input: EvalCaseSaveInput }) =>
      api.put<EvalCaseDetail>(`/eval-cases/${v.id}`, v.input),
    onSuccess: () => qc.invalidateQueries({ queryKey: evalKeys.all }),
  });
}

export function useConfirmEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<EvalCaseDetail>(`/eval-cases/${id}/confirm`),
    onSuccess: () => qc.invalidateQueries({ queryKey: evalKeys.all }),
  });
}

export function useDeleteEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<void>(`/eval-cases/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: evalKeys.all }),
  });
}

// ---- Runs ------------------------------------------------------------------
/** Start a run. A failed start throws ApiError; read `.code` (see `evalErrorCode`). */
export function useStartEvalRun(kind: EvalOwnerKind, id: string) {
  const qc = useQueryClient();
  return useMutation<EvalRunSummary, ApiError, EvalRunCreateInput>({
    mutationFn: (input) =>
      api.post<EvalRunSummary>(`/${ownerPath(kind)}/${id}/eval-runs`, input ?? {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: evalKeys.active });
      qc.invalidateQueries({ queryKey: evalKeys.overview(kind, id) });
    },
  });
}

/** Polls the queued/running runs of all owners while there is one. When a run
 *  leaves the list, its owner's overview, cases, case details and the dashboard refresh. */
export function useActiveEvalRuns() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: evalKeys.active,
    queryFn: () => api.get<EvalRunSummary[]>("/eval-runs/active"),
    refetchInterval: (query) => (query.state.data && query.state.data.length > 0 ? EVAL_POLL_MS : false),
  });

  const prev = useRef<EvalRunSummary[] | undefined>(undefined);
  useEffect(() => {
    if (!q.data) return;
    const before = prev.current;
    prev.current = q.data;
    if (!before) return;
    const ids = new Set(q.data.map((r) => r.id));
    for (const r of before) {
      if (ids.has(r.id)) continue;
      invalidateOwner(qc, r.owner_kind, r.owner_id);
      qc.invalidateQueries({ queryKey: evalKeys.run(r.id) });
    }
  }, [q.data, qc]);

  return q;
}

export function useEvalRun(id: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.run(id),
    queryFn: () => api.get<EvalRunDetail>(`/eval-runs/${id}`),
    enabled: !!id,
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s === "queued" || s === "running" ? EVAL_POLL_MS : false;
    },
  });
}

export function useEvalOverview(kind: EvalOwnerKind, id: string | null | undefined, days: EvalOverviewDays = 30) {
  return useQuery({
    queryKey: evalKeys.overview(kind, id, days),
    queryFn: () =>
      api.get<EvalOwnerOverview>(`/${ownerPath(kind)}/${id}/eval-overview?days=${days}`),
    enabled: !!id,
  });
}

export function useEvalCompare(base: string | null | undefined, head: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.compare(base, head),
    queryFn: () =>
      api.get<EvalCompareView>(
        `/eval-runs/compare?base=${encodeURIComponent(base!)}&head=${encodeURIComponent(head!)}`,
      ),
    enabled: !!base && !!head,
  });
}

export function usePromoteEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.post<EvalPromoteResult>(`/eval-runs/${runId}/promote`),
    onSuccess: (res) => {
      if (res.owner_kind === "agent") {
        qc.invalidateQueries({ queryKey: ["agent", res.owner_id] });
        qc.invalidateQueries({ queryKey: ["agents"] });
      } else {
        qc.invalidateQueries({ queryKey: skillKeys.one(res.owner_id) });
        qc.invalidateQueries({ queryKey: skillKeys.versions(res.owner_id) });
        qc.invalidateQueries({ queryKey: skillKeys.list });
      }
      // "is current config" flags and overviews change with the new version.
      qc.invalidateQueries({ queryKey: evalKeys.all });
    },
  });
}

export function useEvalDashboard() {
  return useQuery({
    queryKey: evalKeys.dashboard,
    queryFn: () => api.get<EvalWorkspaceDashboard>("/eval-dashboard"),
  });
}

// ---- Estimate, Run all, batches (eval parity) ---------------------------------
/** Read-only quote for a run. Always refetched; blocking reasons come in the body. */
export function useEvalEstimate(
  kind: EvalOwnerKind,
  id: string | null | undefined,
  params: EvalEstimateParams,
  enabled: boolean,
) {
  return useQuery({
    queryKey: evalKeys.estimate(kind, id, params),
    queryFn: () =>
      api.get<EvalRunEstimate>(`/${ownerPath(kind)}/${id}/eval-estimate${estimateQueryString(params)}`),
    enabled: enabled && !!id,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

export function useRunAllPlan(enabled: boolean) {
  return useQuery({
    queryKey: evalKeys.runAllPlan,
    queryFn: () => api.get<EvalRunAllPlan>("/eval-run-all/plan"),
    enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

/** Confirm Run all. A 409 exposes `code` and `details.batch_id` on the ApiError. */
export function useConfirmRunAll() {
  const qc = useQueryClient();
  return useMutation<EvalRunAllResult, ApiError, void>({
    mutationFn: () => api.post<EvalRunAllResult>("/eval-run-all", { confirm: true }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: evalKeys.active });
      qc.invalidateQueries({ queryKey: evalKeys.currentBatch });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard });
      for (const row of res.rows) {
        if (row.outcome !== "queued") continue;
        qc.invalidateQueries({ queryKey: evalKeys.overview(row.owner_kind, row.owner_id) });
        qc.invalidateQueries({ queryKey: evalKeys.cases(row.owner_kind, row.owner_id) });
      }
    },
  });
}

/** `details.batch_id` of a 409 from Run all, or undefined. */
export function evalBatchIdFromError(err: unknown): string | undefined {
  if (!(err instanceof ApiError)) return undefined;
  const d = err.details as { batch_id?: unknown } | undefined;
  return typeof d?.batch_id === "string" ? d.batch_id : undefined;
}

/** The active batch, else the latest finished/interrupted one, else null. Polls while mounted so a
 *  batch started in another tab is discovered; a run reaching a terminal state refreshes its owner. */
export function useCurrentEvalBatch() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: evalKeys.currentBatch,
    queryFn: async () => (await api.get<EvalBatch[]>("/eval-batches/current"))[0] ?? null,
    refetchInterval: (query) => currentBatchPollMs(query.state.data),
  });

  const prev = useRef<EvalBatch | null | undefined>(undefined);
  useEffect(() => {
    if (q.data === undefined) return;
    const before = prev.current;
    prev.current = q.data;
    for (const t of terminalTransitions(before, q.data)) invalidateTerminalOwner(qc, t);
  }, [q.data, qc]);

  return q;
}

export function useEvalBatch(id: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.batch(id),
    queryFn: () => api.get<EvalBatch>(`/eval-batches/${id}`),
    enabled: !!id,
    refetchInterval: (query) => (query.state.data?.active ? EVAL_POLL_MS : false),
  });
}
