/* hooks/smart-diff.ts — role-grouped file list for a PR (server-side, deterministic). */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { SmartDiffResponse } from "@devdigest/shared";

/** The key keeps the ["reviews", prId] prefix on purpose: finding actions, runs and review
   deletes invalidate that prefix, so the per-file finding counters refresh. */
export function useSmartDiff(prId: string | null | undefined) {
  return useQuery({
    queryKey: ["reviews", prId, "smart-diff"],
    queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`),
    enabled: !!prId,
    staleTime: 0,
  });
}
