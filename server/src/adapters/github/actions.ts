import { Octokit } from 'octokit';
import type {
  GitHubActionsClient,
  RepoRef,
  ActionsRun,
  ActionsArtifact,
} from '@devdigest/shared/contracts/ci-export.js';
import { withRetry, withTimeout } from '../../platform/resilience.js';
import { AppError } from '../../platform/errors.js';

const TIMEOUT = 30_000;
const DOWNLOAD_TIMEOUT = 120_000;
const MAX_COMMITS = 250;

/** Artifact is bigger than `maxBytes`. Detect with `err instanceof AppError && err.code === 'artifact_too_large'` (413). */
export const ARTIFACT_TOO_LARGE = 'artifact_too_large';
export class ArtifactTooLargeError extends AppError {
  constructor(size: number, maxBytes: number) {
    super(ARTIFACT_TOO_LARGE, `Artifact is ${size} bytes, limit is ${maxBytes}`, 413, { size, maxBytes });
  }
}

/** GitHub Actions API over Octokit (pull ingest). Token is only passed to Octokit, never logged. */
export class OctokitGitHubActionsClient implements GitHubActionsClient {
  // `octokit` is injectable so tests can pass a fake.
  constructor(
    token: string,
    private octokit: Pick<Octokit, 'rest'> = new Octokit({ auth: token }),
  ) {}

  private call<T>(fn: () => Promise<T>, timeout = TIMEOUT): Promise<T> {
    return withRetry(() => withTimeout(fn(), timeout));
  }

  async getRepository(repo: RepoRef): Promise<{ id: number; fullName: string }> {
    const res = await this.call(() => this.octokit.rest.repos.get({ owner: repo.owner, repo: repo.name }));
    return { id: res.data.id, fullName: res.data.full_name };
  }

  /** Unknown workflow (install PR not merged yet, GitHub 404) -> empty list. */
  async listWorkflowRuns(repo: RepoRef, workflowFile: string, perPage: number): Promise<ActionsRun[]> {
    const file = workflowFile.split('/').pop() ?? workflowFile; // GitHub wants the file name only
    try {
      const res = await this.call(() =>
        this.octokit.rest.actions.listWorkflowRuns({
          owner: repo.owner,
          repo: repo.name,
          workflow_id: file,
          event: 'pull_request',
          status: 'completed',
          per_page: perPage,
        }),
      );
      return res.data.workflow_runs.map((r) => ({
        id: r.id,
        runAttempt: r.run_attempt ?? 1,
        headSha: r.head_sha,
        repositoryId: r.repository.id,
        htmlUrl: r.html_url,
        event: r.event,
        status: r.status,
        conclusion: r.conclusion,
        pullRequestNumbers: (r.pull_requests ?? []).map((p) => p.number),
        createdAt: r.created_at,
      }));
    } catch (err) {
      if ((err as { status?: number })?.status === 404) return [];
      throw err;
    }
  }

  async listRunArtifacts(repo: RepoRef, runId: number): Promise<ActionsArtifact[]> {
    const res = await this.call(() =>
      this.octokit.rest.actions.listWorkflowRunArtifacts({
        owner: repo.owner,
        repo: repo.name,
        run_id: runId,
        per_page: 100,
      }),
    );
    return res.data.artifacts.map((a) => ({
      id: a.id,
      name: a.name,
      sizeInBytes: a.size_in_bytes,
      expired: a.expired,
    }));
  }

  async downloadArtifactZip(repo: RepoRef, artifactId: number, maxBytes: number): Promise<Uint8Array> {
    const params = { owner: repo.owner, repo: repo.name, artifact_id: artifactId };
    // Metadata first: reject by size before downloading anything.
    const meta = await this.call(() => this.octokit.rest.actions.getArtifact(params));
    if (meta.data.size_in_bytes > maxBytes) throw new ArtifactTooLargeError(meta.data.size_in_bytes, maxBytes);
    const res = await this.call(
      () => this.octokit.rest.actions.downloadArtifact({ ...params, archive_format: 'zip' }),
      DOWNLOAD_TIMEOUT,
    );
    const bytes = new Uint8Array(res.data as ArrayBuffer);
    if (bytes.byteLength > maxBytes) throw new ArtifactTooLargeError(bytes.byteLength, maxBytes);
    return bytes;
  }

  async listPullCommitShas(repo: RepoRef, prNumber: number): Promise<string[]> {
    const shas: string[] = [];
    for (let page = 1; shas.length < MAX_COMMITS; page++) {
      const res = await this.call(() =>
        this.octokit.rest.pulls.listCommits({ owner: repo.owner, repo: repo.name, pull_number: prNumber, per_page: 100, page }),
      );
      shas.push(...res.data.map((c) => c.sha));
      if (res.data.length < 100) break;
    }
    return shas.slice(0, MAX_COMMITS);
  }
}
