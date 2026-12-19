import { z } from 'zod';

/**
 * Work profile (per-owner routing): repos whose owner is listed in the
 * `work_owners` setting use a separate GitHub token and Anthropic-only LLM routing.
 */

export const WorkProfile = z.enum(['work', 'personal']);
export type WorkProfile = z.infer<typeof WorkProfile>;

/**
 * GitHub owner names treated as "work". Blank entries are dropped and entries are
 * trimmed BEFORE validation; then 1-39 chars each (GitHub login limit), max 50 entries.
 */
export const WorkOwners = z.preprocess(
  (v) =>
    Array.isArray(v)
      ? v.map((x) => (typeof x === 'string' ? x.trim() : x)).filter((x) => x !== '')
      : v,
  z.array(z.string().min(1).max(39)).max(50),
);
export type WorkOwners = z.infer<typeof WorkOwners>;

/** Two Claude defaults used when a work run is remapped to Anthropic. */
export const WorkModels = z.object({
  review: z.string().min(1),
  cheap: z.string().min(1),
});
export type WorkModels = z.infer<typeof WorkModels>;

export const WORK_MODEL_DEFAULTS: WorkModels = {
  review: 'claude-sonnet-5-5',
  cheap: 'claude-haiku-5-5',
};

/** Two OpenRouter defaults used when a personal run is remapped while work owners are set. */
export const PersonalModels = z.object({
  review: z.string().min(1),
  cheap: z.string().min(1),
});
export type PersonalModels = z.infer<typeof PersonalModels>;

export const PERSONAL_MODEL_DEFAULTS: PersonalModels = {
  review: 'anthropic/claude-sonnet-5-5',
  cheap: 'deepseek/deepseek-v4-flash',
};

/** What the run was configured with before a work-profile remap. */
export const RemappedFrom = z.object({
  provider: z.string(),
  model: z.string(),
});
export type RemappedFrom = z.infer<typeof RemappedFrom>;

export const WorkProfileErrorCode = z.enum(['WORK_PROFILE_VIOLATION', 'PERSONAL_PROFILE_VIOLATION', 'CONFIG']);
export type WorkProfileErrorCode = z.infer<typeof WorkProfileErrorCode>;

/** Names the missing secret, never its value. */
export const WorkProfileErrorDetails = z.object({
  secret: z.enum(['GITHUB_TOKEN_WORK', 'ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY']).optional(),
});
export type WorkProfileErrorDetails = z.infer<typeof WorkProfileErrorDetails>;

/** Fork state of a repo: `pending` = not checked yet, `failed` = check errored. */
export const ForkCheck = z.enum(['pending', 'not_fork', 'fork', 'failed']);
export type ForkCheck = z.infer<typeof ForkCheck>;
