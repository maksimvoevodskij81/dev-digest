import { readFileSync } from 'node:fs';
import { RunnerError } from './errors.js';

/**
 * Resolves the PR context (owner/repo/number/title/body/fork) from the
 * GitHub-Actions-injected env vars + the standard `pull_request` event
 * payload — "the CI context" the runner assembles the diff + PR body/title
 * from (T8 action). `GITHUB_REPOSITORY` and `PR_NUMBER` are explicit env vars
 * the generated workflow sets (`server/src/modules/ci/workflow.ts`);
 * `GITHUB_EVENT_PATH` is a default GitHub Actions runtime var (always present)
 * pointing at the JSON payload for the triggering event, which carries the
 * (untrusted, author-controlled) PR title/body and the fork flag.
 */

export interface CiEnv {
  GITHUB_REPOSITORY?: string;
  PR_NUMBER?: string;
  GITHUB_EVENT_PATH?: string;
  [key: string]: string | undefined;
}

export interface PrContext {
  owner: string;
  repo: string;
  prNumber: number;
  /** PR title (untrusted, author-controlled). */
  title: string;
  /** PR body/description (untrusted, author-controlled). */
  body: string;
  /** True when the PR head is a fork — informational only; the workflow
   *  itself is responsible for never scheduling this job for fork PRs. */
  isFork: boolean;
  /** PR head sha (`PR_HEAD_SHA` override, else event `pull_request.head.sha`); never GITHUB_SHA (a merge commit). */
  headSha?: string;
  /** Numeric ids/URL of the Actions run; absent in local runs. */
  repositoryId?: number;
  runId?: number;
  runAttempt?: number;
  runUrl?: string;
}

interface PullRequestEventPayload {
  pull_request?: {
    number?: number;
    title?: string;
    body?: string | null;
    head?: { sha?: string; repo?: { fork?: boolean } | null };
  };
}

function readEventPayload(
  eventPath: string | undefined,
  readFile: typeof readFileSync,
): PullRequestEventPayload | null {
  if (!eventPath) return null;
  let raw: string;
  try {
    raw = readFile(eventPath, 'utf8') as unknown as string;
  } catch {
    return null;
  }
  try {
    return JSON.parse(raw) as PullRequestEventPayload;
  } catch {
    return null;
  }
}

/** Optional positive-integer env var: unset -> undefined, set but not a positive integer -> RunnerError. */
function envInt(env: CiEnv, name: string): number | undefined {
  const raw = env[name];
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n <= 0) {
    throw new RunnerError(`${name} must be a positive integer (got: ${JSON.stringify(raw)})`);
  }
  return n;
}

/** Resolve the PR context from env + (best-effort) event payload. */
export function resolvePrContext(
  env: CiEnv,
  readFile: typeof readFileSync = readFileSync,
): PrContext {
  const repository = env.GITHUB_REPOSITORY;
  if (!repository || !repository.includes('/')) {
    throw new RunnerError(
      `GITHUB_REPOSITORY must be set to "owner/name" (got: ${JSON.stringify(repository)})`,
    );
  }
  const [owner, repo] = repository.split('/', 2) as [string, string];

  const event = readEventPayload(env.GITHUB_EVENT_PATH, readFile);
  const pr = event?.pull_request;

  const prNumberRaw = env.PR_NUMBER ?? (pr?.number != null ? String(pr.number) : undefined);
  const prNumber = prNumberRaw ? Number(prNumberRaw) : NaN;
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    throw new RunnerError(
      `PR_NUMBER must resolve to a positive integer (env PR_NUMBER=${JSON.stringify(env.PR_NUMBER)}, event pull_request.number=${JSON.stringify(pr?.number)})`,
    );
  }

  const headSha = env.PR_HEAD_SHA || pr?.head?.sha || undefined;
  if (headSha !== undefined && !/^[0-9a-f]{40}$/i.test(headSha)) {
    throw new RunnerError(`PR head sha must be 40 hex chars (got: ${JSON.stringify(headSha)})`);
  }
  const repositoryId = envInt(env, 'GITHUB_REPOSITORY_ID');
  const runId = envInt(env, 'GITHUB_RUN_ID');
  const runAttempt = envInt(env, 'GITHUB_RUN_ATTEMPT');
  const runUrl =
    env.DEVDIGEST_RUN_URL ||
    (runId !== undefined && env.GITHUB_SERVER_URL
      ? `${env.GITHUB_SERVER_URL}/${repository}/actions/runs/${runId}`
      : undefined);

  return {
    owner,
    repo,
    prNumber,
    title: pr?.title ?? '',
    body: pr?.body ?? '',
    isFork: pr?.head?.repo?.fork ?? false,
    headSha,
    repositoryId,
    runId,
    runAttempt,
    runUrl,
  };
}
