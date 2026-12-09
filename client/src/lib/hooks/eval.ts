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
  EvalCompareView,
  EvalOwnerOverview,
  EvalPromoteResult,
  EvalRunCreateInput,
  EvalRunDetail,
  EvalRunSummary,
  EvalWorkspaceDashboard,
} from "@devdigest/shared/contracts/eval-pipeline";

/** Single workspace today (no workspace id on the client). Replace when workspaces arrive. */
export const WORKSPACE_KEY = "local";

export type EvalOverviewDays = 7 | 30 | 90 | "all";
export const EVAL_POLL_MS = 2_000;

/** Shared query keys. */
export const evalKeys = {
  all: ["eval", WORKSPACE_KEY] as const,
  cases: (kind: EvalOwnerKind, id: string | null | undefined) =>
    ["eval", WORKSPACE_KEY, "cases", kind, id] as const,
  casesAll: ["eval", WORKSPACE_KEY, "cases"] as const,
  case: (id: string | null | undefined) => ["eval", WORKSPACE_KEY, "case", id] as const,
  caseAll: ["eval", WORKSPACE_KEY, "case"] as const,
  draft: (findingId: string | null | undefined) => ["eval", WORKSPACE_KEY, "draft", findingId] as const,
  active: ["eval", WORKSPACE_KEY, "active"] as const,
  run: (id: string | null | undefined) => ["eval", WORKSPACE_KEY, "run", id] as const,
  overview: (kind: EvalOwnerKind, id: string | null | undefined, days?: EvalOverviewDays) =>
    days === undefined
      ? (["eval", WORKSPACE_KEY, "overview", kind, id] as const)
      : (["eval", WORKSPACE_KEY, "overview", kind, id, days] as const),
  compare: (base: string | null | undefined, head: string | null | undefined) =>
    ["eval", WORKSPACE_KEY, "compare", base, head] as const,
  dashboard: ["eval", WORKSPACE_KEY, "dashboard"] as const,
};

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

export function useEvalDraft(findingId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: evalKeys.draft(findingId),
    queryFn: () => api.get<EvalCaseDraftResponse>(`/findings/${findingId}/eval-draft`),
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
    onSuccess: () => invalidateOwner(qc, kind, id),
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
