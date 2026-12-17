/* hooks/ci.ts — React Query hooks for Export to CI: preview/export, installations, ingested runs. */
"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  CiExportPreview,
  CiExportRequestBody,
  CiExportResult,
  CiInstallationDetail,
  CiRefreshResult,
  CiRunDetail,
  CiRunsPage,
} from "@devdigest/shared/contracts/ci-export";

/** Filters for the runs list; `offset` is managed by the hook (Load more). */
export type CiRunsFilter = { repo?: string; agent_id?: string; limit?: number };

export function useCiPreview(agentId: string) {
  return useMutation({
    mutationFn: (body: CiExportRequestBody) => api.post<CiExportPreview>(`/agents/${agentId}/ci/preview`, body),
  });
}

export function useCiExport(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CiExportRequestBody) => api.post<CiExportResult>(`/agents/${agentId}/ci/export`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ci-installations", agentId] });
      qc.invalidateQueries({ queryKey: ["ci-runs"] });
    },
  });
}

export function useCiInstallations(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ["ci-installations", agentId],
    queryFn: () => api.get<CiInstallationDetail[]>(`/agents/${agentId}/ci/installations`),
    enabled: !!agentId,
    staleTime: 0, // `out_of_date` depends on agent and skill edits made in other tabs
  });
}

/** Pages of 50 (or `limit`); `fetchNextPage` adds the next page. `data.items` is all loaded pages joined. */
export function useCiRuns(filter: CiRunsFilter = {}) {
  return useInfiniteQuery({
    queryKey: ["ci-runs", filter],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ offset: String(pageParam) });
      for (const [k, v] of Object.entries(filter)) if (v != null && v !== "") p.set(k, String(v));
      return api.get<CiRunsPage>(`/ci/runs?${p}`);
    },
    getNextPageParam: (last) => last.next_offset ?? undefined,
    select: (d) => ({ items: d.pages.flatMap((pg) => pg.items) }),
  });
}

export function useCiRun(id: string | null | undefined) {
  return useQuery({
    queryKey: ["ci-run", id],
    queryFn: () => api.get<CiRunDetail>(`/ci/runs/${id}`),
    enabled: !!id,
  });
}

export function useRefreshCiRuns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<CiRefreshResult>("/ci/runs/refresh"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ci-runs"] }),
  });
}
