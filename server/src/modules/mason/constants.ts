/** In-memory cache lifetime for Mason CLI reads. Never persisted (AC-7). */
export const CACHE_TTL_MS = 10_000;

/** Max length of a zod issue excerpt shown in an error (AC-14). */
export const ISSUE_EXCERPT_MAX = 300;

/**
 * One overall deadline for the inbox explain fan-out (starts after the inbox list is loaded).
 * When it passes, tickets not yet explained get the defaults. The inbox list read has no such
 * deadline: it is bounded by the adapter (queue wait + CLI timeout) and fails with MASON_BUSY /
 * MASON_TIMEOUT.
 */
export const INBOX_FANOUT_DEADLINE_MS = 15_000;
/** Explain reads started at once by the fan-out (small, so work not started can be dropped). */
export const INBOX_FANOUT_CONCURRENCY = 2;
