import type { Container } from '../../platform/container.js';
import type { CiRefreshResult, CiRunDetail, CiRunsPage, CiRunsQuery, RepoRef } from '@devdigest/shared/contracts/ci-export.js';
import { ConfigError, ExternalServiceError, NotFoundError, ValidationError, WorkConfigError } from '../../platform/errors.js';
import { isUniqueViolation } from '../../platform/db-errors.js';
import { MAX_ARTIFACT_BYTES } from './constants.js';
import { CiRunsRepository, type GhaInstallation } from './runs-repository.js';
import {
  buildCiTrace,
  computeBlockers,
  isArtifactTooLarge,
  parseArtifactZip,
  pickResultArtifact,
  toCiRunDetail,
  toCiRunStatus,
  validateArtifact,
  verifyArtifact,
} from './ingest-helpers.js';

const RUNS_PER_PAGE = 30;
const REASON_TOO_LARGE = 'Artifact is larger than the limit';

export interface IngestLog {
  warn(obj: Record<string, unknown>, msg: string): void;
}
const consoleLog: IngestLog = { warn: (obj, msg) => console.warn(msg, obj) };

/** Pull channel: fetch result artifacts from GitHub Actions, verify them, store them. */
export class CiIngestService {
  private repo: CiRunsRepository;

  constructor(
    private container: Container,
    private log: IngestLog = consoleLog,
  ) {
    this.repo = new CiRunsRepository(container.db);
  }

  async refresh(workspaceId: string): Promise<CiRefreshResult> {
    const result: CiRefreshResult = { ingested: 0, duplicates: 0, rejected: [] };
    const installations = await this.repo.listGhaInstallations(workspaceId);
    if (installations.length === 0) return result;
    const failed: string[] = [];
    let workConfigError: WorkConfigError | undefined;
    for (const inst of installations) {
      try {
        // A missing personal token is a setup error (ConfigError): let it surface.
        const actions = await this.container.githubActions(inst.repo.split('/')[0] ?? '');
        await this.refreshInstallation(workspaceId, inst, actions, result);
      } catch (err) {
        // A missing work token only breaks work installations: skip them, keep refreshing personal ones.
        if (err instanceof ConfigError && !(err instanceof WorkConfigError)) throw err;
        if (err instanceof WorkConfigError) workConfigError ??= err;
        // Does not fit `rejected` (needs a run id): log without secrets and go on.
        this.log.warn({ repo: inst.repo, status: statusOf(err) }, 'CI refresh skipped an installation');
        failed.push(`${inst.repo} (${err instanceof WorkConfigError ? 'work token missing' : (statusOf(err) ?? 'no response')})`);
      }
    }
    // Nothing could be read at all: an "0 new runs" answer would hide a bad token or missing rights.
    if (failed.length === installations.length) {
      // Every installation failed and one was a missing work token: name the real cause, not "GitHub did not answer".
      if (workConfigError) throw workConfigError;
      throw new ExternalServiceError(`GitHub refused or did not answer for: ${[...new Set(failed)].join(', ')}`);
    }
    return result;
  }

  async listRuns(workspaceId: string, q: CiRunsQuery): Promise<CiRunsPage> {
    const rows = await this.repo.listRuns(workspaceId, { ...q, limit: q.limit + 1 });
    const page = rows.slice(0, q.limit).map(toCiRunDetail);
    return { items: page, next_offset: rows.length > q.limit ? q.offset + q.limit : null };
  }

  async getRun(workspaceId: string, id: string): Promise<CiRunDetail> {
    const row = await this.repo.getRun(workspaceId, id);
    if (!row) throw new NotFoundError('CI run not found');
    return toCiRunDetail(row);
  }

  private async refreshInstallation(
    workspaceId: string,
    inst: GhaInstallation,
    actions: Awaited<ReturnType<Container['githubActions']>>,
    result: CiRefreshResult,
  ): Promise<void> {
    const [owner, name] = inst.repo.split('/');
    const workflowFile = inst.workflowPath?.split('/').pop();
    if (!owner || !name || !workflowFile) return;
    const ref: RepoRef = { owner, name };

    const gh = await actions.getRepository(ref);
    const runs = await actions.listWorkflowRuns(ref, workflowFile, RUNS_PER_PAGE);

    for (const run of runs) {
      if (run.status !== 'completed') continue;
      if (await this.repo.existsRun(workspaceId, gh.id, run.id, run.runAttempt)) {
        result.duplicates++;
        continue;
      }
      try {
        await this.ingestRun(workspaceId, inst, ref, gh.id, run, actions, result);
      } catch (err) {
        if (isUniqueViolation(err)) result.duplicates++;
        else if (isArtifactTooLarge(err)) result.rejected.push({ run_id: run.id, code: 413, reason: REASON_TOO_LARGE });
        else if (err instanceof ValidationError) result.rejected.push({ run_id: run.id, code: 422, reason: err.message });
        else if (err instanceof ConfigError) throw err;
        else this.log.warn({ repo: inst.repo, runId: run.id, status: statusOf(err) }, 'CI refresh skipped a run');
      }
    }
  }

  private async ingestRun(
    workspaceId: string,
    inst: GhaInstallation,
    ref: RepoRef,
    repoIdFromGitHub: number,
    run: Awaited<ReturnType<Awaited<ReturnType<Container['githubActions']>>['listWorkflowRuns']>>[number],
    actions: Awaited<ReturnType<Container['githubActions']>>,
    result: CiRefreshResult,
  ): Promise<void> {
    const artifactInfo = pickResultArtifact(await actions.listRunArtifacts(ref, run.id));
    if (!artifactInfo) return; // the run produced no result (skipped step, expired)
    if (artifactInfo.sizeInBytes > MAX_ARTIFACT_BYTES) {
      result.rejected.push({ run_id: run.id, code: 413, reason: REASON_TOO_LARGE });
      return;
    }
    const zip = await actions.downloadArtifactZip(ref, artifactInfo.id, MAX_ARTIFACT_BYTES);
    // The link shown to the user comes from GitHub, never from the artifact.
    const artifact = { ...validateArtifact(parseArtifactZip(zip, MAX_ARTIFACT_BYTES)), run_url: run.htmlUrl };

    const prNumber = artifact.pr_number ?? run.pullRequestNumbers[0] ?? null;
    const prCommitShas = prNumber == null ? null : await actions.listPullCommitShas(ref, prNumber);
    const reasons = verifyArtifact({
      artifact,
      run,
      repoIdFromGitHub,
      installation: inst,
      prCommitShas,
    });
    if (reasons.length > 0) {
      result.rejected.push({ run_id: run.id, code: 422, reason: reasons.join('; ') });
      return;
    }

    const prId = prNumber == null ? undefined : await this.repo.findPrId(workspaceId, inst.repo, prNumber);
    const model = artifact.model ?? inst.model;
    await this.container.db.transaction((tx) =>
      this.repo.insertCiResult(tx, {
        workspaceId,
        installation: inst,
        prId: prId ?? null,
        prNumber,
        repositoryId: repoIdFromGitHub,
        ghRunId: run.id,
        ghRunAttempt: run.runAttempt,
        commitSha: artifact.commit_sha,
        verdict: artifact.verdict ?? null,
        manifestVersion: artifact.manifest_version,
        model,
        ranAt: new Date(run.createdAt),
        status: toCiRunStatus(artifact),
        findingsCount: artifact.findings_count,
        blockers: computeBlockers(artifact, inst.ciFailOn),
        durationMs: artifact.duration_ms ?? null,
        costUsd: artifact.cost_usd,
        githubUrl: artifact.run_url,
        trace: buildCiTrace({ artifact, provider: inst.provider, model }),
      }),
    );
    result.ingested++;
  }
}

/** HTTP status of a failed GitHub call, if any. Never the message (it could echo request data). */
function statusOf(err: unknown): number | undefined {
  const s = (err as { status?: unknown; statusCode?: unknown } | null)?.status;
  return typeof s === 'number' ? s : undefined;
}
