import { z } from 'zod';
import { ConventionCandidate } from './knowledge.js';

/**
 * Conventions Extractor (L02 homework). A new file on purpose: existing contracts
 * are never edited, so ConventionCandidate is extended here.
 * Import via `@devdigest/shared/contracts/conventions(.js)` — the shared barrel is untouched.
 * Identical copy lives in client/src/vendor/shared/contracts/conventions.ts.
 */

export const ConventionStatus = z.enum(['pending', 'accepted', 'rejected']);
export type ConventionStatus = z.infer<typeof ConventionStatus>;

/** A stored convention: candidate + category, evidence line range and review status. */
export const Convention = ConventionCandidate.extend({
  category: z.string(),
  evidence_line_start: z.number().int().positive(),
  evidence_line_end: z.number().int().positive(),
  status: ConventionStatus,
  updated_at: z.string(),
});
export type Convention = z.infer<typeof Convention>;

/** The last scan of a repo (page header). */
export const ConventionScan = z.object({
  scanned_at: z.string(),
  sample_count: z.number().int().nonnegative(),
  kept_count: z.number().int().nonnegative(),
  dropped_count: z.number().int().nonnegative(),
  model: z.string(),
});
export type ConventionScan = z.infer<typeof ConventionScan>;

/** `GET /repos/:id/conventions` — `scan: null` means the repo was never scanned. */
export const ConventionList = z.object({
  scan: ConventionScan.nullable(),
  items: z.array(Convention),
});
export type ConventionList = z.infer<typeof ConventionList>;

/** `PATCH /conventions/:id` — accept / reject / edit the rule text (evidence is immutable). */
export const ConventionPatch = z
  .object({
    rule: z.string().trim().min(3).max(500),
    status: ConventionStatus,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type ConventionPatch = z.infer<typeof ConventionPatch>;

/** Max candidates the model may return per scan. */
export const CONVENTION_MAX_CANDIDATES = 15;

/** Structured output the model must return (schemaName `ConventionExtraction`). */
export const ConventionExtraction = z.object({
  candidates: z
    .array(
      z.object({
        category: z.string().min(1).max(60),
        rule: z.string().min(3).max(500),
        evidence_path: z.string().min(1),
        evidence_snippet: z.string().min(1).max(2000),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(CONVENTION_MAX_CANDIDATES),
});
export type ConventionExtraction = z.infer<typeof ConventionExtraction>;

/** How accepted conventions become skills: one `repo-conventions` or one per category (P3). */
export const ConventionSkillMode = z.enum(['single', 'per-category']);
export type ConventionSkillMode = z.infer<typeof ConventionSkillMode>;

/** A skill draft built from accepted conventions (editable before saving). */
export const ConventionSkillDraft = z.object({
  name: z.string(),
  description: z.string(),
  body: z.string(),
  /** Ids of the accepted conventions merged into this draft. */
  convention_ids: z.array(z.string()),
});
export type ConventionSkillDraft = z.infer<typeof ConventionSkillDraft>;

/** `POST /repos/:id/conventions/skills` — the user-edited drafts to save. */
export const ConventionSkillsCreate = z.object({
  skills: z
    .array(
      z.object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use kebab-case: lowercase letters, digits and dashes'),
        description: z.string().max(500).default(''),
        body: z.string().min(1).max(50_000),
      }),
    )
    .min(1)
    .max(20),
});
export type ConventionSkillsCreate = z.infer<typeof ConventionSkillsCreate>;
