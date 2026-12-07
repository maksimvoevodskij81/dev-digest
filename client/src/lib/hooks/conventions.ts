/* hooks/conventions.ts — React Query hooks for the Conventions Extractor (L02 HW):
   list + scan, extraction, accept/reject/edit (optimistic), skill drafts and
   creating skills from accepted conventions. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { Skill } from "@devdigest/shared";
import type {
  ConventionList,
  ConventionPatch,
  ConventionSkillDraft,
  ConventionSkillMode,
  ConventionSkillsCreate,
  Convention,
} from "@devdigest/shared/contracts/conventions";
import { skillKeys } from "./skills";

/** Shared query keys — reuse them instead of inventing new ones. */
export const conventionKeys = {
  list: (repoId: string | null | undefined) => ["conventions", repoId] as const,
  draftsAll: (repoId: string | null | undefined) => ["convention-skill-drafts", repoId] as const,
  drafts: (repoId: string | null | undefined, mode: ConventionSkillMode) =>
    ["convention-skill-drafts", repoId, mode] as const,
};

export function useConventions(repoId: string | null | undefined) {
  return useQuery({
    queryKey: conventionKeys.list(repoId),
    queryFn: () => api.get<ConventionList>(`/repos/${repoId}/conventions`),
    enabled: !!repoId,
  });
}

/** Run a scan (10–60 s). The response is the fresh list, written straight into the cache. */
export function useExtractConventions(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ConventionList>(`/repos/${repoId}/conventions/extract`),
    onSuccess: (data) => {
      qc.setQueryData(conventionKeys.list(repoId), data);
      qc.invalidateQueries({ queryKey: conventionKeys.draftsAll(repoId) });
    },
  });
}

export interface PatchConventionArgs {
  id: string;
  patch: ConventionPatch;
}

/** Apply a patch to one item of a cached list (pure; exported for tests). */
export function applyConventionPatch(
  list: ConventionList | undefined,
  id: string,
  patch: Partial<Convention>,
): ConventionList | undefined {
  if (!list) return list;
  return { ...list, items: list.items.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

/**
 * Accept / reject / edit a convention. Optimistic: the list cache changes before the
 * request. Rapid clicks share a `mutationKey`; only the LAST in-flight mutation writes
 * or rolls back the cache (see INSIGHTS 2026-12-02, useSetAgentSkills).
 */
export function usePatchConvention(repoId: string) {
  const qc = useQueryClient();
  const key = conventionKeys.list(repoId);
  const mutationKey = ["patch-convention", repoId] as const;
  const isLastInFlight = () => qc.isMutating({ mutationKey }) === 1;
  return useMutation({
    mutationKey,
    mutationFn: ({ id, patch }: PatchConventionArgs) => api.patch<Convention>(`/conventions/${id}`, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<ConventionList>(key);
      const optimistic: Partial<Convention> = { ...patch };
      if (patch.status) optimistic.accepted = patch.status === "accepted";
      qc.setQueryData<ConventionList>(key, (old) => applyConventionPatch(old, id, optimistic));
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (!isLastInFlight()) return; // a newer edit is pending — its settle refetches
      if (ctx?.previous !== undefined) qc.setQueryData(key, ctx.previous);
      else qc.invalidateQueries({ queryKey: key });
    },
    onSuccess: (data) => {
      if (isLastInFlight()) qc.setQueryData<ConventionList>(key, (old) => applyConventionPatch(old, data.id, data));
    },
    onSettled: () => {
      if (isLastInFlight()) qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: conventionKeys.draftsAll(repoId) });
    },
  });
}

/** Skill drafts built from accepted conventions (server answers 422 if none are accepted). */
export function useConventionSkillDrafts(repoId: string, mode: ConventionSkillMode, enabled = true) {
  return useQuery({
    queryKey: conventionKeys.drafts(repoId, mode),
    queryFn: () =>
      api.get<ConventionSkillDraft[]>(`/repos/${repoId}/conventions/skill-draft?mode=${encodeURIComponent(mode)}`),
    enabled: enabled && !!repoId,
    staleTime: 0,
    retry: false,
  });
}

/** Save the user-edited drafts (new skill, or a new version of an existing name). */
export function useCreateConventionSkills(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ConventionSkillsCreate) => api.post<Skill[]>(`/repos/${repoId}/conventions/skills`, body),
    onSuccess: (skills) => {
      qc.invalidateQueries({ queryKey: skillKeys.list });
      qc.invalidateQueries({ queryKey: conventionKeys.list(repoId) });
      // An existing name gets a NEW VERSION — refresh that skill's page and history too.
      for (const sk of skills) {
        qc.invalidateQueries({ queryKey: skillKeys.one(sk.id) });
        qc.invalidateQueries({ queryKey: skillKeys.versions(sk.id) });
      }
    },
  });
}
