/* hooks/blast.ts — React Query hook for the PR blast radius
   (changed symbols -> callers -> endpoints/crons). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { BlastRadiusResponse } from "@devdigest/shared/contracts/blast.js";

/** Shared query keys — reuse them instead of inventing new ones. */
export const blastKeys = {
  detail: (prId: string | null | undefined) => ["blast", prId] as const,
};

export function useBlastRadius(prId: string | null | undefined) {
  return useQuery({
    queryKey: blastKeys.detail(prId),
    queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast`),
    enabled: !!prId,
    retry: false,
  });
}

/**
 * Rebuild the repo index from the Blast radius card. Invalidates the blast map
 * and the index state, so the card refetches once the resync is accepted.
 */
export function useResyncBlast(prId: string | null | undefined, repoId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ status: string }>(`/repos/${repoId}/resync`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: blastKeys.detail(prId) });
      qc.invalidateQueries({ queryKey: ["repo-intel-state", repoId] });
    },
  });
}
