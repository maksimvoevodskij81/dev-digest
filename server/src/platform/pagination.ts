import { ValidationError } from './errors.js';

export interface Page {
  page: number;
  limit: number;
  offset: number;
}

/** Max page size a client may ask for. */
export const MAX_PAGE_SIZE = 100;

/**
 * Parse `?page=&limit=` query params into a page window.
 * Defaults: page 1, limit 20. A limit above MAX_PAGE_SIZE is clamped.
 */
export function parsePage(q: { page?: string; limit?: string }): Page {
  const page = Number(q.page ?? 1);
  const limit = Number(q.limit ?? 20);
  if (!Number.isInteger(page) || page < 1) throw new ValidationError('page must be >= 1');
  if (limit > MAX_PAGE_SIZE) return { page, limit: MAX_PAGE_SIZE, offset: (page - 1) * MAX_PAGE_SIZE };
  return { page, limit, offset: (page - 1) * limit };
}
