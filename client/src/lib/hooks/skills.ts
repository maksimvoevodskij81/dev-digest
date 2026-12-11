/* hooks/skills.ts — React Query hooks for the L02 Skills Lab: skills CRUD,
   versions/restore, import preview, and agent ↔ skill links (ordered). */
"use client";

import { useQuery, useQueries, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { Agent, AgentSkillLink, Skill } from "@devdigest/shared";
import { useAgents } from "./agents";
import type {
  AgentSkillCounts,
  SkillCreateInput,
  SkillImportPreview,
  SkillImportRequest,
  SkillListItem,
  SkillUpdateInput,
  SkillVersion,
} from "@devdigest/shared/contracts/skills";

/** Shared query keys — reuse them instead of inventing new ones. */
export const skillKeys = {
  list: ["skills"] as const,
  one: (id: string | null | undefined) => ["skill", id] as const,
  versions: (id: string | null | undefined) => ["skill-versions", id] as const,
  agentLinks: (agentId: string | null | undefined) => ["agent-skill-links", agentId] as const,
  agentCounts: ["agent-skill-counts"] as const,
};

/** Create body: `description`/`enabled`/`source` are optional (server defaults apply). */
export type CreateSkillInput = Omit<SkillCreateInput, "description" | "enabled" | "source"> &
  Partial<Pick<SkillCreateInput, "description" | "enabled" | "source">>;

export function useSkills() {
  return useQuery({
    queryKey: skillKeys.list,
    queryFn: () => api.get<SkillListItem[]>("/skills"),
  });
}

export function useSkill(id: string | null | undefined) {
  return useQuery({
    queryKey: skillKeys.one(id),
    queryFn: () => api.get<Skill>(`/skills/${id}`),
    enabled: !!id,
  });
}

export function useSkillVersions(id: string | null | undefined) {
  return useQuery({
    queryKey: skillKeys.versions(id),
    queryFn: () => api.get<SkillVersion[]>(`/skills/${id}/versions`),
    enabled: !!id,
  });
}

export function useCreateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSkillInput) => api.post<Skill>("/skills", input),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: skillKeys.list });
      qc.setQueryData(skillKeys.one(data.id), data);
    },
  });
}

export interface UpdateSkillArgs {
  id: string;
  patch: SkillUpdateInput;
}

export function useUpdateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateSkillArgs) => api.put<Skill>(`/skills/${id}`, patch),
    onSuccess: (data) => {
      qc.setQueryData(skillKeys.one(data.id), data);
      qc.invalidateQueries({ queryKey: skillKeys.list });
      qc.invalidateQueries({ queryKey: skillKeys.versions(data.id) });
    },
  });
}

export function useDeleteSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<void>(`/skills/${id}`),
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: skillKeys.one(id) });
      qc.removeQueries({ queryKey: skillKeys.versions(id) });
      qc.invalidateQueries({ queryKey: skillKeys.list });
      // Links cascade on delete → every agent's links and counts may change.
      qc.invalidateQueries({ queryKey: ["agent-skill-links"] });
      qc.invalidateQueries({ queryKey: skillKeys.agentCounts });
    },
  });
}

export function useRestoreSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post<Skill>(`/skills/${id}/restore`, { version }),
    onSuccess: (data) => {
      qc.setQueryData(skillKeys.one(data.id), data);
      qc.invalidateQueries({ queryKey: skillKeys.versions(data.id) });
      qc.invalidateQueries({ queryKey: skillKeys.list });
    },
  });
}

/** Upload a `.md`/`.zip` and get a preview back. Nothing is saved server-side. */
export function useImportSkillPreview() {
  return useMutation({
    mutationFn: (req: SkillImportRequest) => api.post<SkillImportPreview>("/skills/import", req),
  });
}

export function useAgentSkillLinks(agentId: string | null | undefined) {
  return useQuery({
    queryKey: skillKeys.agentLinks(agentId),
    queryFn: () => api.get<AgentSkillLink[]>(`/agents/${agentId}/skills`),
    enabled: !!agentId,
  });
}

export function useAgentSkillCounts() {
  return useQuery({
    queryKey: skillKeys.agentCounts,
    queryFn: () => api.get<AgentSkillCounts>("/agents/skill-counts"),
  });
}

/**
 * Replace an agent's whole ordered skill set. Optimistic: the links cache is
 * rewritten before the request (the global mutation error toast reports failures).
 *
 * Safe for rapid consecutive edits (drag, drag, toggle): all calls share a
 * `mutationKey`, and only the LAST in-flight mutation touches the cache on settle —
 * an earlier response or rollback never overwrites a newer optimistic order.
 */
export function useSetAgentSkills(agentId: string) {
  const qc = useQueryClient();
  const key = skillKeys.agentLinks(agentId);
  const mutationKey = ["set-agent-skills", agentId] as const;
  const isLastInFlight = () => qc.isMutating({ mutationKey }) === 1;
  return useMutation({
    mutationKey,
    mutationFn: ({ skill_ids }: { skill_ids: string[] }) =>
      api.post<AgentSkillLink[]>(`/agents/${agentId}/skills`, { skill_ids }),
    onMutate: async ({ skill_ids }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<AgentSkillLink[]>(key);
      qc.setQueryData<AgentSkillLink[]>(
        key,
        skill_ids.map((skill_id, order) => ({ agent_id: agentId, skill_id, order })),
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (!isLastInFlight()) return; // a newer edit is pending — its settle refetches
      if (ctx?.previous !== undefined) qc.setQueryData(key, ctx.previous);
      else qc.invalidateQueries({ queryKey: key });
    },
    onSuccess: (data) => {
      if (isLastInFlight()) qc.setQueryData(key, data);
    },
    onSettled: () => {
      if (isLastInFlight()) qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: skillKeys.list }); // agent_count
      qc.invalidateQueries({ queryKey: skillKeys.agentCounts });
    },
  });
}

/** Agents that link `skillId` (L06 skill evals host picker). No server endpoint lists them, so
    read each agent's links with the same key as `useAgentSkillLinks` (shared cache). */
export function useSkillLinkedAgents(skillId: string) {
  const agents = useAgents();
  const list: Agent[] = agents.data ?? [];
  const links = useQueries({
    queries: list.map((a) => ({
      queryKey: skillKeys.agentLinks(a.id),
      queryFn: () => api.get<AgentSkillLink[]>(`/agents/${a.id}/skills`),
    })),
  });
  const loading = agents.isLoading || links.some((q) => q.isLoading);
  const linked = list.filter((_, i) => links[i]?.data?.some((l) => l.skill_id === skillId));
  return { linked, loading };
}
