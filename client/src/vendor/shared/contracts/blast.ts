import { z } from 'zod';
import { BlastRadius } from './brief.js';

export const BlastDegradedReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

export const BlastStats = z.object({
  symbols: z.number().int().nonnegative(),
  callers: z.number().int().nonnegative(),
  endpoints: z.number().int().nonnegative(),
  crons: z.number().int().nonnegative(),
});
export type BlastStats = z.infer<typeof BlastStats>;

/** GET /pulls/:id/blast. BlastRadius + additive fields; downstream is sorted by rank (highest first). */
export const BlastRadiusResponse = BlastRadius.extend({
  stats: BlastStats,
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(),
  repo_id: z.string(),
  repo_full_name: z.string(),
  /** Commit the caller line numbers belong to: the index sha, else the PR head sha. */
  commit_sha: z.string(),
  /** From repo-intel constants (MAX_CALLERS_PER_SYMBOL). */
  max_callers_per_symbol: z.number().int().positive(),
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;
