import { homedir } from 'node:os';
import { join } from 'node:path';

export const READ_TIMEOUT_MS = 15_000;
export const DECIDE_TIMEOUT_MS = 60_000;
/** End of a run's output kept for the page. */
export const RUN_TAIL_MAX = 2_000;
/** Longest a read may wait for a free CLI slot before it fails with MASON_BUSY. */
export const QUEUE_WAIT_TIMEOUT_MS = 15_000;
export const MAX_STDOUT_BYTES = 4 * 1024 * 1024;
export const MAX_STDERR_BYTES = 64 * 1024;
export const MAX_CONCURRENT_READS = 2;
/** Length of the stdout excerpt / stderr tail shown in an error (AC-14, AC-15). */
export const ERROR_TEXT_MAX = 300;

export const DEFAULT_CLI_PATH = join(homedir(), 'flow-engine', 'bin', 'flow-engine');
export const DEFAULT_FLOW_HOME = join(homedir(), 'flow');

/**
 * Environment passed to the CLI: names and prefixes only. Secrets of this app
 * (ANTHROPIC_API_KEY, GITHUB_TOKEN, DATABASE_URL, ...) are NOT here on purpose.
 */
export const ENV_ALLOWLIST_NAMES: readonly string[] = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'TMPDIR',
  'TERM',
  'REPOS_ROOT',
];
export const ENV_ALLOWLIST_PREFIXES: readonly string[] = ['LC_', 'FLOW_'];
/** Never forwarded, even though it matches `FLOW_`: a dry run must not leak into a read. */
export const ENV_DENYLIST_NAMES: readonly string[] = ['FLOW_DRY_RUN'];

export const STDOUT_HINT = 'update flow-engine (status --json / inbox --json need a newer version)';
