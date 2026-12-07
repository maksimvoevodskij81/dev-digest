/** Caps for the intent classifier input (pure constants, no I/O). */
export const MAX_GITHUB_REFS = 5;
export const MAX_URL_REFS = 3;
export const MAX_FILE_REFS = 5;
/** Total characters of resolved references that may reach the model. */
export const REFERENCE_BUDGET_CHARS = 12_000;
export const REF_FILE_EXTS = ['.md', '.mdx', '.txt'] as const;
export const MAX_BODY_CHARS = 4_000;
export const MAX_ISSUE_BODY_CHARS = 2_000;
