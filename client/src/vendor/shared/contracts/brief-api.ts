import { z } from 'zod';
import { PrBrief, Risk, ReviewFocusItem } from './brief.js';
import { BlastDegradedReason } from './blast.js';
import { ResolvedProjectDoc } from './project-context.js';
import { WorkProfile, RemappedFrom } from './work-profile.js';

/** PR Brief API: cached payload, response and the model output schema. */

export const BriefMissingSource = z.enum(['intent', 'blast', 'specs', 'linked_issue', 'description']);
export type BriefMissingSource = z.infer<typeof BriefMissingSource>;

export const BriefSpecUsed = ResolvedProjectDoc.omit({ text: true });
export type BriefSpecUsed = z.infer<typeof BriefSpecUsed>;

export const BriefDropped = z.object({
  risk_file_refs: z.number().int().min(0),
  risks: z.number().int().min(0),
  review_focus: z.number().int().min(0),
});
export type BriefDropped = z.infer<typeof BriefDropped>;

export const BriefMeta = z.object({
  head_sha: z.string(),
  generated_at: z.string().datetime(),
  provider: z.string(),
  model: z.string(),
  attempts: z.number().int(),
  input_tokens: z.number().int(),
  budget_tokens: z.number().int(),
  missing: z.array(BriefMissingSource),
  blast_reason: BlastDegradedReason.nullable(),
  blast_partial: z.boolean(),
  specs_used: z.array(BriefSpecUsed),
  truncated: z.array(z.string()),
  dropped: BriefDropped,
  /** Work profile of the generation; absent on briefs cached before the feature. */
  profile: WorkProfile.optional(),
  remapped_from: RemappedFrom.nullable().optional(),
});
export type BriefMeta = z.infer<typeof BriefMeta>;

export const CachedBrief = z.object({
  brief: PrBrief,
  meta: BriefMeta,
});
export type CachedBrief = z.infer<typeof CachedBrief>;

export const PrBriefResponse = z.object({
  pr_id: z.string(),
  brief: PrBrief.nullable(),
  meta: BriefMeta.nullable(),
  current_head_sha: z.string(),
  stale: z.boolean(),
});
export type PrBriefResponse = z.infer<typeof PrBriefResponse>;

/** What the model must return. `line >= 1` is checked here, before grounding. */
export const BriefModelOutput = z.object({
  summary: z.string(),
  risks: z.array(Risk),
  review_focus: z.array(ReviewFocusItem),
});
export type BriefModelOutput = z.infer<typeof BriefModelOutput>;
