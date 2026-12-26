import { z } from 'zod';

/**
 * External findings (Mason cockpit, Part A): inline review comments from Copilot, Aikido and
 * colleagues, imported from GitHub (read only) and stored as findings of one review per PR
 * and source. A new file on purpose: existing contracts are only extended additively.
 * Identical copy lives in client/src/vendor/shared/contracts/external-findings.ts.
 */

/** Source label of findings produced by DevDigest agents. Readers use `source ?? 'devdigest'`. */
export const EXTERNAL_SOURCE_DEVDIGEST = 'devdigest';

/** Source label: lowercase letters, digits, `_` and `-`, 1..30 chars. */
export const ExternalSourceLabel = z.string().regex(/^[a-z0-9_-]{1,30}$/, 'Use 1-30 chars: a-z, 0-9, _ or -');

/** One mapping from a GitHub author login to a source label. */
export const ExternalReviewSource = z
  .object({
    login: z.string().min(1).max(100),
    source: ExternalSourceLabel,
  })
  // `devdigest` marks findings of our own agents; an external source must never use it.
  .refine((v) => v.source !== EXTERNAL_SOURCE_DEVDIGEST, {
    message: `Source label "${EXTERNAL_SOURCE_DEVDIGEST}" is reserved`,
    path: ['source'],
  });
export type ExternalReviewSource = z.infer<typeof ExternalReviewSource>;

export const ExternalReviewSources = z.array(ExternalReviewSource).max(20);
export type ExternalReviewSources = z.infer<typeof ExternalReviewSources>;

export const DEFAULT_EXTERNAL_REVIEW_SOURCES: ExternalReviewSource[] = [
  { login: 'Copilot', source: 'copilot' },
  { login: 'aikido-pr-checks[bot]', source: 'aikido' },
];

/** State flags of an external finding, shown as text chips. */
export const ExternalFindingFlags = z.object({
  edited: z.boolean(),
  outdated: z.boolean(),
  deleted_on_github: z.boolean(),
  body_cut: z.boolean(),
});
export type ExternalFindingFlags = z.infer<typeof ExternalFindingFlags>;

/** Optional fields added to `FindingRecord` (all nullish so old fixtures stay valid). */
export const ExternalFindingFields = z.object({
  source: z.string().optional(),
  external_id: z.number().int().nullable().optional(),
  html_url: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  flags: ExternalFindingFlags.optional(),
});
export type ExternalFindingFields = z.infer<typeof ExternalFindingFields>;

/** Result of one import run (POST /pulls/:id/comments/import). */
export const ExternalImportResult = z.object({
  imported: z.number().int(),
  updated: z.number().int(),
  unchanged: z.number().int(),
  flagged_deleted: z.number().int(),
  skipped_by_author: z.array(z.object({ author: z.string(), count: z.number().int() })),
  truncated: z.boolean(),
});
export type ExternalImportResult = z.infer<typeof ExternalImportResult>;

/** Import status of one PR, for the status line on the Findings tab. */
export const ExternalImportStatus = z.object({
  last_attempt_at: z.string().nullable(),
  last_success_at: z.string().nullable(),
  last_error: z.string().nullable(),
  last_result: ExternalImportResult.nullable(),
});
export type ExternalImportStatus = z.infer<typeof ExternalImportStatus>;

/** What was already made from a finding: an eval case and/or a skill note. */
export const FindingLinks = z.object({
  eval_case: z
    .object({
      id: z.string(),
      owner_kind: z.enum(['agent', 'skill']),
      owner_id: z.string(),
    })
    .nullable(),
  skill_note: z
    .object({
      skill_id: z.string(),
      skill_name: z.string(),
      version: z.number().int(),
    })
    .nullable(),
});
export type FindingLinks = z.infer<typeof FindingLinks>;

/** GET /pulls/:id/finding-links: finding id -> links. */
export const FindingLinksResponse = z.record(z.string(), FindingLinks);
export type FindingLinksResponse = z.infer<typeof FindingLinksResponse>;

/** GET /findings/:id/skill-draft: text the owner edits before saving; nothing is written. */
export const FindingSkillDraft = z.object({
  finding_id: z.string(),
  source: z.string(),
  text: z.string(),
  change_note: z.string(),
});
export type FindingSkillDraft = z.infer<typeof FindingSkillDraft>;

/** Query of GET /findings/:id/eval-draft; required for external findings. */
export const EvalDraftOwnerQuery = z.object({
  owner_kind: z.enum(['agent', 'skill']).optional(),
  owner_id: z.string().min(1).optional(),
});
export type EvalDraftOwnerQuery = z.infer<typeof EvalDraftOwnerQuery>;
