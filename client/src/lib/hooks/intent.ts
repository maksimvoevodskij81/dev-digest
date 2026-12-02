/* hooks/intent.ts — React Query hooks for the PR intent (summary + in/out of scope):
   read the cached record and recompute it on demand. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrIntentRecord } from "@devdigest/shared";

/** Shared query keys — reuse them instead of inventing new ones. */
export const intentKeys = {
  detail: (prId: string | null | undefined) => ["intent", prId] as const,
};

export function useIntent(prId: string | null | undefined) {
  return useQuery({
    queryKey: intentKeys.detail(prId),
    queryFn: () => api.get<PrIntentRecord>(`/pulls/${prId}/intent`),
    enabled: !!prId,
    retry: false,
    staleTime: Infinity,
  });
}

/** Force a fresh intent extraction; the response replaces the cached record. */
export function useRecomputeIntent(prId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrIntentRecord>(`/pulls/${prId}/intent/recompute`),
    onSuccess: (data) => {
      qc.setQueryData(intentKeys.detail(prId), data);
    },
  });
}
