import { EVAL_DIFF_MAX_CHARS, EVAL_PR_BODY_MAX_CHARS, EVAL_MAX_BATCH_EXECUTIONS } from '@devdigest/shared/contracts/eval-pipeline.js';

// ---- Limits (spec NF-3, NF-4, NF-5) ----------------------------------------
export const MAX_CASE_DIFF_CHARS = EVAL_DIFF_MAX_CHARS; // 200 000
export const MAX_PR_BODY_CHARS = EVAL_PR_BODY_MAX_CHARS; // 10 000
export const MAX_CASES_PER_OWNER = 200;
export const MAX_EXECUTIONS_PER_RUN = 100;
export const EXECUTION_TIMEOUT_MS = 120_000;
export const CASE_NAME_MAX_CHARS = 60;
export const ERROR_MESSAGE_MAX_CHARS = 200;

// ---- Messages --------------------------------------------------------------
export const ACCEPT_OR_DISMISS_FIRST = 'Accept or dismiss the finding first';
export const NO_FILES_MESSAGE = 'No files for this PR yet - open the PR to load its files';
export const STALE_PREVIEW = 'PR changed, regenerate the preview';
export const DIFF_REDUCED = (file: string): string => `Diff reduced to ${file} (PR diff too large)`;

/** Task line sent as the "PR description" frame of an eval execution (wrapped as untrusted by reviewer-core). */
export const EVAL_TASK_LINE = 'Review this pull request diff.';

// ---- Eval parity: estimate and Run all (P-12, P-13, P-26, P-39, SA-4) -------
/** History window per owner and model (P-12). */
export const ESTIMATE_OWNER_RUNS = 10;
/** History window per model across the workspace (P-13). */
export const ESTIMATE_WORKSPACE_RUNS = 20;
/** Total executions allowed in one Run all batch (P-26). */
export const MAX_BATCH_EXECUTIONS = EVAL_MAX_BATCH_EXECUTIONS; // 500, single source in the contract
/** Runner deadline = executions x (timeout + grace) + base (SA-4). */
export const RUNNER_GRACE_MS = 5_000;
export const RUNNER_BASE_MS = 30_000;
export const BATCH_DEADLINE_ERROR = 'batch deadline exceeded';
export const BATCH_WAITING_MESSAGE = 'This eval is waiting in a Run all batch';
export const TOO_MANY_EXECUTIONS = (max: number, arms: 1 | 2): string =>
  arms === 2
    ? `Too many executions (max ${max} per run) - skill runs execute every case twice`
    : `Too many executions (max ${max} per run)`;
