/**
 * Postgres error helpers. Drizzle (0.4x) wraps driver errors in a
 * DrizzleQueryError whose `cause` carries the postgres-js error, so check both.
 */
const UNIQUE_VIOLATION = '23505';

function pgCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as { code?: unknown; cause?: unknown };
  if (typeof e.code === 'string') return e.code;
  return e.cause ? pgCode(e.cause) : undefined;
}

/** True when `err` (or its cause) is a unique-constraint violation (23505). */
export function isUniqueViolation(err: unknown): boolean {
  return pgCode(err) === UNIQUE_VIOLATION;
}
