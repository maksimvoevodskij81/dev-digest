import { describe, it, expect, vi, afterEach } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { MockGitHubActionsClient } from '../src/adapters/mocks.js';
import { CiIngestService } from '../src/modules/ci/ingest-service.js';
import { CiRunsRepository } from '../src/modules/ci/runs-repository.js';
import { ConfigError, ExternalServiceError } from '../src/platform/errors.js';

const inst = (repo: string) => ({
  id: `i-${repo}`, agentId: 'a1', repo, repositoryId: null, workflowPath: '.github/workflows/devdigest-x.yml',
  ciFailOn: 'critical' as const, provider: 'openrouter', model: 'm',
});
const mkRun = (id: number) => ({
  id, runAttempt: 1, headSha: 'abc', repositoryId: 1, htmlUrl: 'u', event: 'pull_request',
  status: 'completed', conclusion: 'success', pullRequestNumbers: [5], createdAt: '2026-01-01T00:00:00Z',
});
const goodJson = (runId: number) => ({
  findings_count: 0, cost_usd: null, agent: 'a', repository_id: 1, repository: 'o/r', commit_sha: 'abc',
  run_id: runId, run_attempt: 1, run_url: 'https://x', manifest_version: 'v', pr_number: 5,
});
const zip = (o: unknown) => zipSync({ 'devdigest-result.json': strToU8(JSON.stringify(o)) });

function setup(installations: ReturnType<typeof inst>[], actions: MockGitHubActionsClient | Error) {
  vi.spyOn(CiRunsRepository.prototype, 'listGhaInstallations').mockResolvedValue(installations);
  vi.spyOn(CiRunsRepository.prototype, 'existsRun').mockResolvedValue(false);
  vi.spyOn(CiRunsRepository.prototype, 'findPrId').mockResolvedValue(undefined);
  const insert = vi.spyOn(CiRunsRepository.prototype, 'insertCiResult').mockResolvedValue({ agentRunId: 'r', ciRunId: 'c' });
  const container = {
    db: { transaction: (fn: (tx: unknown) => unknown) => fn({}) },
    githubActions: async () => { if (actions instanceof Error) throw actions; return actions; },
  };
  const log = { warn: vi.fn() };
  return { svc: new CiIngestService(container as never, log), insert, log };
}

afterEach(() => vi.restoreAllMocks());

describe('CiIngestService.refresh', () => {
  it('surfaces a missing token as ConfigError and stores nothing', async () => {
    const { svc, insert } = setup([inst('o/r')], new ConfigError('GITHUB_TOKEN is not configured'));
    await expect(svc.refresh('ws')).rejects.toBeInstanceOf(ConfigError);
    expect(insert).not.toHaveBeenCalled();
  });

  it('ingests a valid run, rejects a bad one (422) and an oversized one (413)', async () => {
    const gh = new MockGitHubActionsClient();
    gh.setRuns('devdigest-x.yml', [mkRun(1), mkRun(2), mkRun(3)]);
    for (const id of [1, 2, 3]) gh.setArtifacts(id, [{ id: 10 + id, name: 'devdigest-result', sizeInBytes: 10, expired: false }]);
    gh.setZip(11, zip(goodJson(1)));
    gh.setZip(12, zip({ findings_count: 0 }));
    gh.setArtifacts(3, [{ id: 13, name: 'devdigest-result', sizeInBytes: 10_000_000, expired: false }]);
    gh.setCommits(5, ['abc']);
    const { svc, insert } = setup([inst('o/r')], gh);
    const res = await svc.refresh('ws');
    // expect: 1 stored, run 2 -> 422, run 3 -> 413 without a download
    expect(res.ingested).toBe(1);
    expect(res.rejected).toEqual([
      { run_id: 2, code: 422, reason: expect.stringContaining('commit_sha') },
      { run_id: 3, code: 413, reason: expect.any(String) },
    ]);
    expect(insert).toHaveBeenCalledTimes(1);
    // expect: the stored link is GitHub's, not the one written in the artifact
    expect(insert.mock.calls[0]![1].githubUrl).toBe('u');
    expect(gh.calls.filter((c) => c.method === 'downloadArtifactZip')).toHaveLength(2);
  });

  it('one broken installation does not stop the others', async () => {
    const gh = new MockGitHubActionsClient();
    const orig = gh.getRepository.bind(gh);
    gh.getRepository = async (r) => { if (r.name === 'bad') throw Object.assign(new Error('boom'), { status: 404 }); return orig(r); };
    gh.setRuns('devdigest-x.yml', [mkRun(1)]);
    gh.setArtifacts(1, [{ id: 11, name: 'devdigest-result', sizeInBytes: 10, expired: false }]);
    gh.setZip(11, zip(goodJson(1)));
    gh.setCommits(5, ['abc']);
    const { svc, log } = setup([inst('o/bad'), inst('o/r')], gh);
    const res = await svc.refresh('ws');
    expect(res.ingested).toBe(1);
    expect(log.warn).toHaveBeenCalledWith({ repo: 'o/bad', status: 404 }, expect.any(String));
  });

  it('reports an error when every installation fails', async () => {
    const gh = new MockGitHubActionsClient();
    gh.getRepository = async () => { throw Object.assign(new Error('token abc'), { status: 403 }); };
    const { svc } = setup([inst('o/r')], gh);
    // expect: 502 naming the repo and status, without the raw GitHub message
    const err = await svc.refresh('ws').catch((e) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err.message).toContain('o/r (403)');
    expect(err.message).not.toContain('token abc');
  });
});
