/* hooks/external-findings.ts — import of GitHub review comments as external findings,
   import status, finding links (eval case / skill note) and the add-to-skill draft. */
"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  ExternalImportResult,
  ExternalImportStatus,
  FindingLinksResponse,
  FindingSkillDraft,
} from "@devdigest/shared/contracts/external-findings.js";
import type { DiscussionSummaryResponse, PrDiscussion } from "@devdigest/shared/contracts/pr-discussion.js";

/** Finding links live under the ["reviews", prId] prefix on purpose: finding actions,
   runs and review deletes invalidate that prefix, so the links refresh with no new wiring. */
export const externalKeys = {
  importStatus: (prId: string | null | undefined) => ["external-import-status", prId] as const,
  discussion: (prId: string | null | undefined) => ["pr-discussion", prId] as const,
  discussionSummary: (prId: string | null | undefined) => ["pr-discussion-summary", prId] as const,
  links: (prId: string | null | undefined) => ["reviews", prId, "links"] as const,
  skillDraft: (findingId: string | null | undefined) => ["finding-skill-draft", findingId] as const,
};

/** Imports the PR's GitHub inline review comments (button, retry, page open). */
export function useImportComments(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    // One key per PR, so any component can see an import started elsewhere (useIsMutating).
    mutationKey: ["import-comments", prId],
    mutationFn: () => api.post<ExternalImportResult>(`/pulls/${prId}/comments/import`),
    // A failed import leaves the cached reviews as they are (errors stay in the mutation state).
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reviews", prId] });
      qc.invalidateQueries({ queryKey: externalKeys.importStatus(prId) });
      qc.invalidateQueries({ queryKey: externalKeys.links(prId) });
    },
    // The status row also records the failure, so refresh it on error too.
    onError: () => qc.invalidateQueries({ queryKey: externalKeys.importStatus(prId) }),
  });
}

/** Triggers one import when the PR page opens: once per prId per mount, no retry loop.
   Returns the mutation so the page can show the state. */
export function useImportOnOpen(prId: string | null | undefined) {
  const m = useImportComments(prId);
  const done = useRef<string | null>(null);
  const { mutate } = m;
  useEffect(() => {
    if (!prId || done.current === prId) return;
    done.current = prId;
    mutate();
  }, [prId, mutate]);
  return m;
}

export function useImportStatus(prId: string | null | undefined) {
  return useQuery({
    queryKey: externalKeys.importStatus(prId),
    queryFn: () => api.get<ExternalImportStatus>(`/pulls/${prId}/comments/import-status`),
    enabled: !!prId,
  });
}

/** Every comment of the PR, read live from GitHub on each opening of the tab. */
export function usePrDiscussion(prId: string | null | undefined) {
  return useQuery({
    queryKey: externalKeys.discussion(prId),
    queryFn: () => api.get<PrDiscussion>(`/pulls/${prId}/discussion`),
    enabled: !!prId,
    staleTime: 0,
  });
}

/** Last model summary of the discussion, or null. Reading it never calls the model. */
export function useDiscussionSummary(prId: string) {
  return useQuery({
    queryKey: externalKeys.discussionSummary(prId),
    queryFn: () => api.get<DiscussionSummaryResponse>(`/pulls/${prId}/discussion/summary`),
  });
}

/** One model call; the server reads GitHub again, so the list on the page is refreshed too. */
export function useGenerateDiscussionSummary(prId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<DiscussionSummaryResponse>(`/pulls/${prId}/discussion/summary`),
    onSuccess: (res) => {
      qc.setQueryData(externalKeys.discussionSummary(prId), res);
      qc.invalidateQueries({ queryKey: externalKeys.discussion(prId) });
    },
  });
}

/** finding id -> { eval_case, skill_note }. */
export function useFindingLinks(prId: string | null | undefined) {
  return useQuery({
    queryKey: externalKeys.links(prId),
    queryFn: () => api.get<FindingLinksResponse>(`/pulls/${prId}/finding-links`),
    enabled: !!prId,
  });
}

/** Draft text for "add to skill". Nothing is written; the owner edits it first. */
export function useFindingSkillDraft(findingId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: externalKeys.skillDraft(findingId),
    queryFn: () => api.get<FindingSkillDraft>(`/findings/${findingId}/skill-draft`),
    enabled: enabled && !!findingId,
    staleTime: 0,
    gcTime: 0,
  });
}
