/* hooks/blast.ts — React Query hook for the PR blast radius
   (changed symbols -> callers -> endpoints/crons). */
"use client";

import { useQuery } from "@tanstack/react-query";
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
