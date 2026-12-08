/* hooks/project-context.ts — React Query hooks for Project Context: Markdown docs from the
   reviewed repo, attached by hand to agents and skills. Attachments are (owner, path) only. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  AttachmentsView,
  DocAttachedTo,
  DocAttachmentToggleBody,
  ProjectDocContent,
  ProjectDocList,
  SetAttachmentsBody,
} from "@devdigest/shared/contracts/project-context.js";

export type ProjectContextOwnerKind = "agent" | "skill";

/** Shared query keys. Invalidate by prefix (the first element). */
export const projectContextKeys = {
  docs: (repoId: string | null | undefined) => ["project-docs", repoId] as const,
  doc: (repoId: string | null | undefined, path: string | null | undefined) =>
    ["project-doc", repoId, path] as const,
  attachments: (
    kind: ProjectContextOwnerKind,
    ownerId: string | null | undefined,
    repoId: string | null | undefined,
  ) => ["project-context-attachments", kind, ownerId, repoId] as const,
  attachedTo: (repoId: string | null | undefined, path: string | null | undefined) =>
    ["project-doc-attached-to", repoId, path] as const,
};

const ownerBase = (kind: ProjectContextOwnerKind, ownerId: string) =>
  `/${kind === "agent" ? "agents" : "skills"}/${ownerId}/project-context`;

export function useProjectDocs(repoId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.docs(repoId),
    queryFn: () => api.get<ProjectDocList>(`/repos/${repoId}/project-context/docs`),
    enabled: !!repoId,
  });
}

export function useProjectDocContent(
  repoId: string | null | undefined,
  path: string | null | undefined,
) {
  return useQuery({
    queryKey: projectContextKeys.doc(repoId, path),
    queryFn: () =>
      api.get<ProjectDocContent>(
        `/repos/${repoId}/project-context/doc?path=${encodeURIComponent(path ?? "")}`,
      ),
    enabled: !!repoId && !!path,
  });
}

export function useOwnerAttachments(
  kind: ProjectContextOwnerKind,
  ownerId: string | null | undefined,
  repoId: string | null | undefined,
) {
  return useQuery({
    queryKey: projectContextKeys.attachments(kind, ownerId, repoId),
    queryFn: () =>
      api.get<AttachmentsView>(
        `${ownerBase(kind, ownerId as string)}?repoId=${encodeURIComponent(repoId as string)}`,
      ),
    enabled: !!ownerId && !!repoId,
  });
}

export function useDocAttachedTo(
  repoId: string | null | undefined,
  path: string | null | undefined,
) {
  return useQuery({
    queryKey: projectContextKeys.attachedTo(repoId, path),
    queryFn: () =>
      api.get<DocAttachedTo>(
        `/repos/${repoId}/project-context/attached-to?path=${encodeURIComponent(path ?? "")}`,
      ),
    enabled: !!repoId && !!path,
  });
}

/** A change on any surface must show on the others (AC-13), so invalidate all three by prefix. */
function useInvalidateProjectContext() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["project-context-attachments"] });
    qc.invalidateQueries({ queryKey: ["project-doc-attached-to"] });
    qc.invalidateQueries({ queryKey: ["project-docs"] });
  };
}

/** Editor save (agent tab, skill section): body is paths only, never document text. */
export function useSaveOwnerAttachments(
  kind: ProjectContextOwnerKind,
  ownerId: string | null | undefined,
) {
  const invalidate = useInvalidateProjectContext();
  return useMutation({
    mutationFn: (body: { repo_id: string; paths: string[]; detach?: string[] }) => {
      const payload: SetAttachmentsBody = {
        repo_id: body.repo_id,
        paths: body.paths,
        detach: body.detach ?? [],
      };
      return api.put<AttachmentsView>(ownerBase(kind, ownerId as string), payload);
    },
    onSuccess: invalidate,
  });
}

/** Project Context page: attach or detach one path for one owner. */
export function useToggleDocAttachment(repoId: string | null | undefined) {
  const invalidate = useInvalidateProjectContext();
  return useMutation({
    mutationFn: (body: DocAttachmentToggleBody) =>
      api.put<DocAttachedTo>(`/repos/${repoId}/project-context/attachments`, body),
    onSuccess: invalidate,
  });
}
