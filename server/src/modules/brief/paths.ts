/**
 * The ONLY path normalizer in the brief module: removes exactly one leading `./` or `/`.
 * No backslash rewrite, no trimming, no case change (no fuzzy matching).
 */
export function normalizeBriefPath(p: string): string {
  if (p.startsWith('./')) return p.slice(2);
  if (p.startsWith('/')) return p.slice(1);
  return p;
}

/** Facts cannot fit the input budget even after every trimming step. */
export class BriefBudgetError extends Error {
  constructor(message = 'PR facts cannot fit the brief input budget') {
    super(message);
    this.name = 'BriefBudgetError';
  }
}
