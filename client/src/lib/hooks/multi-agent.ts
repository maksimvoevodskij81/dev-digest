/* hooks/multi-agent.ts — React Query hooks for multi-agent review (start, poll, findings, estimate). */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  MultiRun,
  MultiRunFindings,
  MultiRunLatest,
  MultiRunStartResponse,
  PullFindingGroups,
  RunEstimate,
} from "@devdigest/shared/contracts/multi-agent";

export function useStartMultiReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ prId, agentIds }: { prId: string; agentIds: string[] }) =>
      api.post<MultiRunStartResponse>(`/pulls/${prId}/review`, { agent_ids: agentIds }),
    onSuccess: (_d, { prId }) => {
      for (const key of ["pr-runs", "pr-active-runs", "multi-run-latest"]) {
        void qc.invalidateQueries({ queryKey: [key, prId] });
      }
    },
  });
}

/** Polls every 3 s while the multi-run is running (NF-1). */
export function useMultiRun(id: string | null | undefined) {
  return useQuery({
    queryKey: ["multi-run", id],
    queryFn: () => api.get<MultiRun>(`/multi-runs/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.status === "running" ? 3000 : false),
  });
}

export function useLatestMultiRun(prId: string | null | undefined) {
  return useQuery({
    queryKey: ["multi-run-latest", prId],
    queryFn: () => api.get<MultiRunLatest>(`/pulls/${prId}/multi-runs/latest`),
    enabled: !!prId,
  });
}

/** Key starts with ["reviews", prId] so finding actions / run-finished refresh it (R6). */
export function useMultiRunFindings(id: string | null | undefined, prId: string | null | undefined) {
  return useQuery({
    queryKey: ["reviews", prId, "multi-run", id],
    queryFn: () => api.get<MultiRunFindings>(`/multi-runs/${id}/findings`),
    enabled: !!id && !!prId,
  });
}

/** Ids stay in selection order: the server sums waves of agents in that order. */
export function useRunEstimate(agentIds: string[]) {
  return useQuery({
    queryKey: ["multi-run-estimate", agentIds],
    queryFn: () => api.get<RunEstimate>(`/multi-runs/estimate?agent_ids=${agentIds.join(",")}`),
    enabled: agentIds.length > 0,
  });
}

/** Same problem seen by 2+ reviewers of a pull request. Key starts with ["reviews", prId] so finding actions and imports refresh it. */
export function usePullFindingGroups(prId: string | null | undefined) {
  return useQuery({
    queryKey: ["reviews", prId, "finding-groups"],
    queryFn: () => api.get<PullFindingGroups>(`/pulls/${prId}/finding-groups`),
    enabled: !!prId,
  });
}
