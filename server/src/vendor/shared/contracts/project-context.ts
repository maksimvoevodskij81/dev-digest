import { z } from 'zod';

/**
 * Project Context: Markdown documents from the reviewed repo (`specs/`, `docs/`, `insights/`)
 * that a reviewer attaches by hand to agents and skills. Attachments are stored as
 * (owner, repo-relative path) and resolved to text at run start.
 */

/** Default document roots (globs relative to the repo root). Only `.md` files match. */
export const DEFAULT_PROJECT_CONTEXT_ROOTS: readonly string[] = ['**/{specs,docs,insights}/**/*.md'];
/** Per-run budget for all attached documents together (cl100k_base tokens). */
export const PROJECT_CONTEXT_BUDGET_TOKENS = 16000;
/** Per-document size limit; larger files are listed but cannot be attached. */
export const PROJECT_DOC_MAX_BYTES = 512 * 1024;
/** Max documents listed per repo (and max paths in one request). */
export const PROJECT_DOC_LIST_CAP = 1000;

export const ProjectDocType = z.enum(['spec', 'doc', 'insight', 'other']);
export type ProjectDocType = z.infer<typeof ProjectDocType>;

const OwnerKind = z.enum(['agent', 'skill']);

/** One document in the list. */
export const ProjectDoc = z.object({
  /** Repo-relative, forward slashes. */
  path: z.string(),
  type: ProjectDocType,
  size_bytes: z.number().int().nonnegative(),
  tokens: z.number().int().nonnegative(),
  /** True when `tokens` is a byte estimate `ceil(size_bytes/4)` (file over 512 KB or unreadable). */
  tokens_estimated: z.boolean(),
  updated_at: z.string().nullable(),
  used_by_agents: z.number().int().nonnegative(),
});
export type ProjectDoc = z.infer<typeof ProjectDoc>;

export const ProjectDocList = z.object({
  status: z.enum(['ok', 'not_cloned']),
  roots: z.array(z.string()),
  truncated: z.boolean(),
  docs: z.array(ProjectDoc),
});
export type ProjectDocList = z.infer<typeof ProjectDocList>;

export const ProjectDocContent = z.object({
  path: z.string(),
  type: ProjectDocType,
  tokens: z.number().int().nonnegative(),
  text: z.string(),
  /** True when `text` was cut for the preview. */
  truncated: z.boolean(),
});
export type ProjectDocContent = z.infer<typeof ProjectDocContent>;

/** Repo-agnostic: an attachment is (owner, path). */
export const Attachment = z.object({
  owner_kind: OwnerKind,
  owner_id: z.string(),
  path: z.string(),
});
export type Attachment = z.infer<typeof Attachment>;

export const AttachmentsView = z.object({
  repo_id: z.string(),
  paths: z.array(z.string()),
  /** Attached but not listed for this repo. */
  not_in_repo: z.array(z.string()),
});
export type AttachmentsView = z.infer<typeof AttachmentsView>;

export const DocAttachedTo = z.object({
  path: z.string(),
  agents: z.array(z.object({ id: z.string(), name: z.string() })),
  skills: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type DocAttachedTo = z.infer<typeof DocAttachedTo>;

/** Result of resolving one attached document at run start. Reusable by other features. */
export const ResolvedProjectDoc = z.object({
  path: z.string(),
  type: ProjectDocType,
  origin: z.object({ kind: OwnerKind, id: z.string(), name: z.string() }),
  status: z.enum(['attached', 'skipped']),
  reason: z
    .enum(['not_found', 'unreadable', 'not_allowed', 'outside_repo', 'too_large', 'over_budget', 'clone_missing'])
    .nullable(),
  /** 0 when skipped. */
  tokens: z.number().int().nonnegative(),
  /** null when skipped. */
  text: z.string().nullable(),
});
export type ResolvedProjectDoc = z.infer<typeof ResolvedProjectDoc>;

/** PUT /agents/:id/project-context and /skills/:id/project-context. */
export const SetAttachmentsBody = z.object({
  repo_id: z.string().uuid(),
  paths: z.array(z.string().min(1).max(1024)).max(PROJECT_DOC_LIST_CAP),
  detach: z.array(z.string().min(1).max(1024)).max(PROJECT_DOC_LIST_CAP).default([]),
});
export type SetAttachmentsBody = z.infer<typeof SetAttachmentsBody>;

/** PUT /repos/:id/project-context/attachments. */
export const DocAttachmentToggleBody = z.object({
  path: z.string().min(1).max(1024),
  owner_kind: OwnerKind,
  owner_id: z.string().uuid(),
  attached: z.boolean(),
});
export type DocAttachmentToggleBody = z.infer<typeof DocAttachmentToggleBody>;

export const DocPathQuery = z.object({ path: z.string().min(1).max(1024) });
export type DocPathQuery = z.infer<typeof DocPathQuery>;

export const RepoIdQuery = z.object({ repoId: z.string().uuid() });
export type RepoIdQuery = z.infer<typeof RepoIdQuery>;
