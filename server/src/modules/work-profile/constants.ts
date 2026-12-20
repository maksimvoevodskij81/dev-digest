/** Settings keys read by the work profile (non-secret, `settings` table). */
export const WORK_OWNERS_KEY = 'work_owners';
export const WORK_MODELS_KEY = 'work_models';
export const PERSONAL_MODELS_KEY = 'personal_models';

/** Provider every work run is forced onto (AC-12..AC-14). */
export const WORK_PROVIDER = 'anthropic' as const;

/** The only provider a personal context may use while work owners are set (AC-27). */
export const PERSONAL_PROVIDER = 'openrouter' as const;

/** Reasons shown to the user when a repo is work without an owner match (AC-2a). */
export const REASON_OWNER_MATCH = 'repo owner is in work owners';
export const REASON_FORK_PARENT_MATCH = 'fork parent owner is in work owners';
export const REASON_FORK_SOURCE_MATCH = 'fork root owner is in work owners';
export const REASON_FORK_SOURCE_UNKNOWN =
  'fork root not checked yet; treated as work (fail safe)';
export const REASON_FORK_PENDING = 'fork parent not checked yet; treated as work (fail safe)';
export const REASON_FORK_FAILED = 'fork parent check failed; treated as work (fail safe)';
export const REASON_FORK_UNKNOWN = 'fork parent unknown; treated as work (fail safe)';
