/* hooks/brief.ts — React Query hooks for the PR Brief (why + risk).
   GET only reads the cache; the model runs only on an explicit POST. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrBriefResponse } from "@devdigest/shared/contracts/brief-api.js";

/** Shared query keys — reuse them instead of inventing new ones. */
export const briefKeys = {
  detail: (prId: string | null | undefined) => ["brief", prId] as const,
};

/** Read the cached brief. Never triggers generation. */
export function useBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: briefKeys.detail(prId),
    queryFn: () => api.get<PrBriefResponse>(`/pulls/${prId}/brief`),
    enabled: !!prId,
    retry: false,
  });
}

/**
 * Generate (or regenerate) the brief. Cancels in-flight reads so a slow older GET
 * cannot overwrite the result, seeds the cache with the POST response, then
 * revalidates with a GET. Callers decide when to call `mutate`; nothing runs on mount.
 */
export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  const key = briefKeys.detail(prId);
  return useMutation({
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    onMutate: () => qc.cancelQueries({ queryKey: key }),
    onSuccess: (res) => {
      qc.setQueryData(key, res);
      qc.invalidateQueries({ queryKey: key });
    },
  });
}
