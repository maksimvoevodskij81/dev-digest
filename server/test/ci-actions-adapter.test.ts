import { describe, it, expect, vi } from 'vitest';
import { OctokitGitHubActionsClient } from '../src/adapters/github/actions.js';
import { ArtifactTooLargeError } from '../src/platform/errors.js';
import { loadConfig } from '../src/platform/config.js';
import type { Db } from '../src/db/client.js';
import { Container } from '../src/platform/container.js';
import { MockGitHubActionsClient } from '../src/adapters/mocks.js';

const repo = { owner: 'o', name: 'r' };

function fake(over: Record<string, unknown> = {}) {
  const actions = {
    getArtifact: vi.fn(async () => ({ data: { size_in_bytes: 100 } })),
    downloadArtifact: vi.fn(async () => ({ data: new Uint8Array(100).buffer })),
    listWorkflowRuns: vi.fn(async () => ({
      data: {
        workflow_runs: [
          {
            id: 7, run_attempt: 2, head_sha: 'abc', repository: { id: 42 }, html_url: 'u',
            event: 'pull_request', status: 'completed', conclusion: 'success',
            pull_requests: [{ number: 5 }], created_at: 't',
          },
        ],
      },
    })),
    ...over,
  };
  return { actions, client: new OctokitGitHubActionsClient('tok', { rest: { actions } } as never) };
}

describe('OctokitGitHubActionsClient', () => {
  it('does not download an artifact larger than max', async () => {
    const { actions, client } = fake();
    // expect: rejected as too large, and download never called
    await expect(client.downloadArtifactZip(repo, 1, 50)).rejects.toBeInstanceOf(ArtifactTooLargeError);
    expect(actions.downloadArtifact).not.toHaveBeenCalled();
  });

  it('rejects when the downloaded bytes exceed max', async () => {
    const { client } = fake({ getArtifact: vi.fn(async () => ({ data: { size_in_bytes: 1 } })) });
    await expect(client.downloadArtifactZip(repo, 1, 50)).rejects.toMatchObject({ code: 'artifact_too_large', statusCode: 413 });
  });

  it('downloads an artifact within the limit', async () => {
    const { client } = fake();
    expect((await client.downloadArtifactZip(repo, 1, 100)).byteLength).toBe(100);
  });

  it('maps run fields and sends the workflow basename', async () => {
    const { actions, client } = fake();
    const runs = await client.listWorkflowRuns(repo, '.github/workflows/devdigest-x.yml', 10);
    // expect: GitHub gets the file name only
    expect(actions.listWorkflowRuns).toHaveBeenCalledWith(expect.objectContaining({ workflow_id: 'devdigest-x.yml' }));
    expect(runs[0]).toMatchObject({ id: 7, headSha: 'abc', repositoryId: 42, runAttempt: 2, pullRequestNumbers: [5] });
  });

  it('returns an empty list when GitHub does not know the workflow (404)', async () => {
    const { client } = fake({ listWorkflowRuns: vi.fn(async () => { throw Object.assign(new Error('nf'), { status: 404 }); }) });
    expect(await client.listWorkflowRuns(repo, 'x.yml', 10)).toEqual([]);
  });
});

describe('Container.githubActions', () => {
  it('returns the override when set', async () => {
    const mock = new MockGitHubActionsClient();
    const c = new Container(loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv), {} as Db, { githubActions: mock });
    expect(await c.githubActions()).toBe(mock);
  });
});
