import { homedir } from 'node:os';
import { join } from 'node:path';

export const READ_TIMEOUT_MS = 15_000;
/** `close` wants a reason; the owner is not asked for one. */
export const ARCHIVE_NOTE = 'archived in DevDigest';
export const DECIDE_TIMEOUT_MS = 60_000;
/** `recheck` asks a model about the code. Must stay above the engine's own limit (`reviewTimeoutMs`, 15 min): a killed answer is paid and lost. */
export const RECHECK_TIMEOUT_MS = 16 * 60_000;
/** `translate` asks a model. Above the engine's own limit (90 s). */
export const TRANSLATE_TIMEOUT_MS = 100_000;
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
/**
 * Extra names for `run` only: git over SSH, proxies, package restore, checks in Docker. No secrets: Mason reads its
 * Jira token from its own file, and a feed token named in the facts (`restoreEnvKeep`) needs a run in the terminal.
 */
export const RUN_ENV_NAMES: readonly string[] = [
  'SSH_AUTH_SOCK', 'JIRA_BASE_URL', 'NUGET_PACKAGES', 'DOTNET_ROOT', 'DOCKER_HOST', 'GH_CONFIG_DIR', 'XDG_CONFIG_HOME',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy',
];
/** Never forwarded, even though it matches `FLOW_`: a dry run must not leak into a read; writes are refused instead. */
export const ENV_DENYLIST_NAMES: readonly string[] = ['FLOW_DRY_RUN'];

export const STDOUT_HINT = 'update flow-engine (status --json / inbox --json need a newer version)';

/** Largest test screenshot that is served. */
export const MAX_SHOT_BYTES = 10 * 1024 * 1024;
export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
