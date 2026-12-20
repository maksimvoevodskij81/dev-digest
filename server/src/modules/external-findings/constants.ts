/** Import rules for external review comments (Mason cockpit, Part A). Neutral values, no secrets. */

/** Most comments imported per PR per import (AC-49). */
export const IMPORT_MAX_COMMENTS = 500;
/** Comments read per PR during a poll: one list call per PR (AC-46a). */
export const POLL_IMPORT_MAX_COMMENTS = 100;
/** Rationale is cut at this many chars and flagged `body_cut` (AC-49). */
export const BODY_MAX = 4000;
/** Title = first non-empty line of the body, cut at this many chars (AC-49). */
export const TITLE_MAX = 120;
/** Most PRs imported during one poll (AC-46a). */
export const POLL_MAX_PRS = 50;
/** Parallel GitHub reads during a poll. */
export const POLL_CONCURRENCY = 4;

/** Neutral values for fields an external comment does not have. */
export const EXTERNAL_SEVERITY = 'SUGGESTION';
export const EXTERNAL_CATEGORY = 'external';
export const EXTERNAL_CONFIDENCE = 0;
/** Source label for a colleague's comment. */
export const HUMAN_SOURCE = 'human';
