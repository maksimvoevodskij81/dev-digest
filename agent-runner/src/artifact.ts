import type { Finding } from '@devdigest/shared';
import { createHash } from 'node:crypto';
import { CiResultArtifactV2 } from '@devdigest/shared/contracts/ci-export.js';
import { RunnerError } from './errors.js';

/** Runner version string embedded in every artifact (informational only). */
export const RUNNER_VERSION = '1';

export interface BuildResultArtifactInput {
  findings: Finding[];
  costUsd: number | null;
  durationMs: number;
  agent: string;
  prNumber: number;
  /** From the deterministic payload event (APPROVE | COMMENT | REQUEST_CHANGES), never the model's own verdict. */
  verdict: string;
  model: string;
  manifestVersion: string;
  repository: string;
  repositoryId?: number | undefined;
  commitSha?: string | undefined;
  runId?: number | undefined;
  runAttempt?: number | undefined;
  runUrl?: string | undefined;
}

/** First 12 hex chars of sha256 over the manifest file bytes (same algorithm as server `ci/manifest.ts`). */
export function manifestHash(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 12);
}

function severityCounts(findings: Finding[]): { critical: number; warning: number; suggestion: number } {
  const counts = { critical: 0, warning: 0, suggestion: 0 };
  for (const f of findings) {
    if (f.severity === 'CRITICAL') counts.critical++;
    else if (f.severity === 'WARNING') counts.warning++;
    else counts.suggestion++;
  }
  return counts;
}

/**
 * Build + validate the `devdigest-result.json` artifact (AC-26). Validated
 * against the SAME `CiResultArtifact` Zod contract the studio's ingest path
 * (T6) will `safeParse` on the way back in, so a malformed artifact fails
 * loudly here rather than silently on ingest.
 */
export function buildResultArtifact(input: BuildResultArtifactInput): CiResultArtifactV2 {
  const counts = severityCounts(input.findings);
  const candidate = {
    findings_count: input.findings.length,
    critical: counts.critical,
    warning: counts.warning,
    suggestion: counts.suggestion,
    cost_usd: input.costUsd,
    duration_ms: input.durationMs,
    agent: input.agent,
    version: RUNNER_VERSION,
    pr_number: input.prNumber,
    verdict: input.verdict,
    model: input.model,
    runner_version: RUNNER_VERSION,
    manifest_version: input.manifestVersion,
    repository: input.repository,
    // Optional identity fields are left out (not null) in local runs.
    ...(input.repositoryId !== undefined && { repository_id: input.repositoryId }),
    ...(input.commitSha !== undefined && { commit_sha: input.commitSha }),
    ...(input.runId !== undefined && { run_id: input.runId }),
    ...(input.runAttempt !== undefined && { run_attempt: input.runAttempt }),
    ...(input.runUrl !== undefined && { run_url: input.runUrl }),
  };
  const result = CiResultArtifactV2.safeParse(candidate);
  if (!result.success) {
    // Should be unreachable — every field above is shaped to the schema. If
    // this ever fires it's a genuine internal bug, not a user/config error.
    throw new RunnerError(
      `Internal error: built result artifact failed CiResultArtifactV2 validation: ${result.error.message}`,
    );
  }
  return result.data;
}
