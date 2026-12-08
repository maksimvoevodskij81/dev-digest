import type { SmartDiffRole } from '@devdigest/shared';

/** Whole model input + output budget. */
export const BRIEF_BUDGET_TOKENS = 8000;
export const BRIEF_MAX_OUTPUT_TOKENS = 2000;
/** Room kept for one repair re-prompt. */
export const REPROMPT_RESERVE_TOKENS = 300;
export const BRIEF_PROMPT_BUDGET = BRIEF_BUDGET_TOKENS - BRIEF_MAX_OUTPUT_TOKENS - REPROMPT_RESERVE_TOKENS;

/** 2 retries = 3 attempts. */
export const BRIEF_MAX_RETRIES = 2;
export const BRIEF_DEADLINE_MS = 60_000;

export const BRIEF_MAX_RISKS = 8;
export const BRIEF_MAX_FOCUS = 10;
export const BRIEF_SUMMARY_MAX_CHARS = 600;
export const BRIEF_ITEM_MAX_CHARS = 300;

export const BRIEF_RATE_LIMIT = { max: 10, timeWindow: '1 minute' } as const;

/** Most important first (used when trimming files). */
export const ROLE_PRIORITY: readonly SmartDiffRole[] = ['core', 'wiring', 'tests', 'docs', 'boilerplate'];

/** Order in which the prompt is trimmed to fit the budget. */
export const TRUNCATION_ORDER = [
  'specs',
  'linked_issue',
  'description',
  'blast_callers',
  'hunk_headers',
  'files',
] as const;
export type TruncationStep = (typeof TRUNCATION_ORDER)[number];

/** Order of `meta.missing`. */
export const MISSING_ORDER = ['intent', 'blast', 'specs', 'linked_issue', 'description'] as const;

/** Blast reasons that mean "no usable blast data" (index_partial still gives a partial fact). */
export const BLAST_MISSING_REASONS = ['flag_off', 'index_failed', 'repo_too_large', 'no_data'] as const;

export const NO_FILES_MESSAGE = 'This pull request has no changed files to summarize.';
export const LOG_PREFIX = 'brief';
