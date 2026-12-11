export {
  DEFAULT_PROJECT_CONTEXT_ROOTS,
  PROJECT_CONTEXT_BUDGET_TOKENS,
  PROJECT_DOC_MAX_BYTES,
  PROJECT_DOC_LIST_CAP,
} from '@devdigest/shared/contracts/project-context.js';

/** Directory names that are never listed or read (AC-2). */
export const SKIP_DIR_NAMES: readonly string[] = ['.git', 'node_modules'];

/** Prefix of the Live Log line written at run start (AC-33). */
export const PROJECT_CONTEXT_LOG_PREFIX = 'project context';
