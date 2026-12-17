import { unzipSync } from 'fflate';
import {
  CiResultArtifactStrict,
  type ActionsRun,
  type ActionsArtifact,
  type CiRunDetail,
} from '@devdigest/shared/contracts/ci-export.js';
import type { CiRunStatus } from '@devdigest/shared/contracts/eval-ci.js';
import { RunTrace } from '@devdigest/shared/contracts/trace.js';
import { AppError, ValidationError } from '../../platform/errors.js';
import { ARTIFACT_NAME, RESULT_FILE } from './constants.js';

/** Pure ingest rules: no I/O, no Fastify, no Drizzle. */

/** Mirror of the adapter's `ARTIFACT_TOO_LARGE`; modules must not import adapters. */
const ARTIFACT_TOO_LARGE = 'artifact_too_large';
const MAX_NAME = 200;

export type CiFailOn = 'never' | 'critical' | 'warning' | 'any';

export const isArtifactTooLarge = (err: unknown): boolean =>
  err instanceof AppError && err.code === ARTIFACT_TOO_LARGE;

/** Newest non-expired artifact named `devdigest-result` (a re-run can leave several). Highest id = newest. */
export function pickResultArtifact(list: ActionsArtifact[]): ActionsArtifact | undefined {
  return list
    .filter((a) => a.name === ARTIFACT_NAME && !a.expired)
    .sort((a, b) => b.id - a.id)[0];
}

/** Reads `devdigest-result.json` from the zip. `originalSize` is checked BEFORE inflating (zip bomb). */
export function parseArtifactZip(bytes: Uint8Array, maxBytes: number): unknown {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (f.name !== RESULT_FILE) return false;
        if (f.originalSize > maxBytes) throw new ValidationError('Result file is too large');
        return true;
      },
    });
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError('Artifact is not a readable zip');
  }
  const data = files[RESULT_FILE];
  if (!data) throw new ValidationError('Artifact has no result file');
  try {
    return JSON.parse(new TextDecoder('utf-8').decode(data));
  } catch {
    throw new ValidationError('Result file is not valid JSON');
  }
}

/** 422 on any shape problem. The message lists field names only, never artifact values. */
export function validateArtifact(json: unknown): CiResultArtifactStrict {
  const r = CiResultArtifactStrict.safeParse(json);
  if (r.success) return r.data;
  const fields = [...new Set(r.error.issues.map((i) => String(i.path[0] ?? 'result')))].slice(0, 5);
  throw new ValidationError(`Result file is invalid: ${fields.join(', ')}`);
}

export interface VerifyInput {
  artifact: CiResultArtifactStrict;
  run: ActionsRun;
  repoIdFromGitHub: number;
  installation: { repositoryId: number | null };
  /** Commits of the PR; null when no PR number is known, which is rejected (AC-39). */
  prCommitShas: string[] | null;
}

/** Fixed short reasons (AC-39). Empty list = the artifact belongs to this run. */
export function verifyArtifact({ artifact, run, repoIdFromGitHub, installation, prCommitShas }: VerifyInput): string[] {
  const reasons: string[] = [];
  if (artifact.run_id !== run.id) reasons.push('run id does not match');
  if (artifact.run_attempt !== run.runAttempt) reasons.push('run attempt does not match');
  if (artifact.repository_id !== run.repositoryId || run.repositoryId !== repoIdFromGitHub) {
    reasons.push('repository id does not match');
  } else if (installation.repositoryId != null && installation.repositoryId !== artifact.repository_id) {
    reasons.push('repository id does not match the installation');
  }
  if (artifact.commit_sha !== run.headSha) reasons.push('commit does not match the run');
  else if (!prCommitShas) reasons.push('pull request number is missing');
  else if (!prCommitShas.includes(artifact.commit_sha)) reasons.push('commit is not in the pull request');
  if (artifact.pr_number != null && run.pullRequestNumbers.length > 0 && !run.pullRequestNumbers.includes(artifact.pr_number)) {
    reasons.push('pull request does not match the run');
  }
  return reasons;
}

export const toCiRunStatus = (a: { findings_count: number }): CiRunStatus =>
  a.findings_count === 0 ? 'no_findings' : 'succeeded';

/** The artifact has severity counts but no blocker count: derive it from the agent's gate. */
export function computeBlockers(a: CiResultArtifactStrict, ciFailOn: CiFailOn): number {
  if (a.verdict?.toUpperCase() !== 'REQUEST_CHANGES') return 0;
  const c = a.critical ?? 0;
  const w = a.warning ?? 0;
  const s = a.suggestion ?? 0;
  if (ciFailOn === 'critical') return c;
  if (ciFailOn === 'warning') return c + w;
  if (ciFailOn === 'any') return c + w + s;
  return 0;
}

export interface TraceInput {
  artifact: CiResultArtifactStrict;
  provider: string | null;
  model: string;
}

/** A minimal `RunTrace` (AC-43): the CI runner sends counts, not prompts. */
export function buildCiTrace({ artifact, provider, model }: TraceInput): RunTrace {
  const line = (msg: string) => ({ t: '00.00', kind: 'info' as const, msg });
  return RunTrace.parse({
    config: {
      agent: artifact.agent.slice(0, MAX_NAME),
      version: artifact.manifest_version,
      provider,
      model,
      pr: artifact.pr_number ?? null,
      source: 'ci',
    },
    stats: {
      duration_ms: artifact.duration_ms ?? 0,
      tokens_in: 0,
      tokens_out: 0,
      findings: artifact.findings_count,
      grounding: 'n/a',
    },
    prompt_assembly: { system: '', user: '' },
    tool_calls: [],
    raw_output: '',
    memory_pulled: [],
    specs_read: [],
    log: [
      line(`commit_sha=${artifact.commit_sha}`),
      line(`runner_version=${(artifact.runner_version ?? 'unknown').slice(0, MAX_NAME)}`),
      line(`run_url=${artifact.run_url.slice(0, 500)}`),
    ],
  });
}

export interface CiRunRow {
  id: string;
  ciInstallationId: string | null;
  agentId: string | null;
  agentRunId: string | null;
  agentName: string | null;
  prId: string | null;
  repo: string | null;
  commitSha: string | null;
  ghRunAttempt: number | null;
  verdict: string | null;
  durationMs: number | null;
  manifestVersion: string | null;
  model: string | null;
  prNumber: number | null;
  ranAt: Date | null;
  status: string | null;
  findingsCount: number | null;
  costUsd: number | null;
  githubUrl: string | null;
  source: string | null;
}

export const toCiRunDetail = (r: CiRunRow): CiRunDetail => ({
  id: r.id,
  ci_installation_id: r.ciInstallationId,
  pr_number: r.prNumber,
  ran_at: r.ranAt ? r.ranAt.toISOString() : null,
  status: r.status,
  findings_count: r.findingsCount,
  cost_usd: r.costUsd,
  github_url: r.githubUrl,
  source: r.source,
  agent: r.agentName,
  duration_s: r.durationMs == null ? null : r.durationMs / 1000,
  repo: r.repo ?? '',
  commit_sha: r.commitSha ?? '',
  verdict: r.verdict,
  agent_run_id: r.agentRunId,
  agent_id: r.agentId,
  manifest_version: r.manifestVersion,
  model: r.model,
  pr_id: r.prId,
  run_attempt: r.ghRunAttempt,
});
