/* hooks/agent-performance.ts — GET /agents/performance for the dashboard and the agent Stats tab. */
"use client";

import { useQuery } from "@tanstack/react-query";
import type { AgentPerf } from "@devdigest/shared";
import { api } from "../api";
import { periodRange, type Period } from "../../components/agent-performance/helpers";

/** Keyed by the period (not by "now": a changing instant would refetch endlessly); the instants are
 *  computed in queryFn. Invalid range = no request. staleTime 0: accept/dismiss happens on other pages. */
export function useAgentPerformance({ period, from, to, agentId }: Period & { agentId?: string }) {
  const p: Period = { period, from, to };
  return useQuery({
    queryKey: ["agent-performance", period, from, to, agentId ?? null],
    queryFn: () => {
      const range = periodRange(p, new Date());
      if (!range) throw new Error("Invalid period");
      const qs = new URLSearchParams(range);
      if (agentId) qs.set("agent_id", agentId);
      return api.get<AgentPerf>(`/agents/performance?${qs}`);
    },
    enabled: periodRange(p, new Date()) !== null,
    staleTime: 0,
    gcTime: 0, // a period opened again starts empty, not with old numbers (AC-10)
  });
}
