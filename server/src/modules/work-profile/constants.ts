/** Settings keys read by the work profile (non-secret, `settings` table). */
export const WORK_OWNERS_KEY = 'work_owners';
export const WORK_MODELS_KEY = 'work_models';

/** Provider every work run is forced onto (AC-12..AC-14). */
export const WORK_PROVIDER = 'anthropic' as const;

/** Reasons shown to the user when a repo is work without an owner match (AC-2a). */
export const REASON_OWNER_MATCH = 'repo owner is in work owners';
export const REASON_FORK_PARENT_MATCH = 'fork parent owner is in work owners';
export const REASON_FORK_PENDING = 'fork parent not checked yet; treated as work (fail safe)';
export const REASON_FORK_FAILED = 'fork parent check failed; treated as work (fail safe)';
export const REASON_FORK_UNKNOWN = 'fork parent unknown; treated as work (fail safe)';
