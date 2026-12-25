/** Runs in these statuses count; queued and running do not. */
export const COUNTED_STATUSES = ['done', 'failed', 'cancelled'] as const;
export const TREND_RUNS = 10;
export const DEFAULT_PERIOD_DAYS = 30;
export const UNKNOWN_MODEL = 'unknown';
