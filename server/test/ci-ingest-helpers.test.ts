import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { RunTrace } from '@devdigest/shared/contracts/trace.js';
import type { ActionsRun } from '@devdigest/shared/contracts/ci-export.js';
import {
  parseArtifactZip,
  validateArtifact,
  verifyArtifact,
  computeBlockers,
  buildCiTrace,
  pickResultArtifact,
  toCiRunStatus,
} from '../src/modules/ci/ingest-helpers.js';

const artifact = () =>
  validateArtifact({
    findings_count: 3,
    critical: 1,
    warning: 1,
    suggestion: 1,
    cost_usd: null,
    agent: 'reviewer',
    repository_id: 42,
    repository: 'o/r',
    commit_sha: 'abc',
    run_id: 7,
    run_attempt: 1,
    run_url: 'https://github.com/o/r/actions/runs/7',
    manifest_version: 'deadbeef0000',
    verdict: 'REQUEST_CHANGES',
    pr_number: 5,
  });
const run: ActionsRun = {
  id: 7, runAttempt: 1, headSha: 'abc', repositoryId: 42, htmlUrl: 'u', event: 'pull_request',
  status: 'completed', conclusion: 'success', pullRequestNumbers: [5], createdAt: '2026-01-01T00:00:00Z',
};
const verify = (over: Partial<Parameters<typeof verifyArtifact>[0]> = {}) =>
  verifyArtifact({ artifact: artifact(), run, repoIdFromGitHub: 42, installation: { repositoryId: 42 }, prCommitShas: ['abc'], ...over });

describe('ingest helpers', () => {
  it('fails closed when no pull request number is known (AC-39)', () => {
    // expect: the commit cannot be checked against a PR, so the result is rejected
    expect(verify({ prCommitShas: null })).toEqual(['pull request number is missing']);
  });

  it('rejects invalid JSON and a missing commit_sha with 422', () => {
    const zip = zipSync({ 'devdigest-result.json': strToU8('{nope') });
    // expect: 422 validation error, not a crash
    expect(() => parseArtifactZip(zip, 1000)).toThrow(expect.objectContaining({ statusCode: 422 }));
    expect(() => validateArtifact({ findings_count: 0, cost_usd: null, agent: 'a' })).toThrow(
      expect.objectContaining({ statusCode: 422, message: expect.stringContaining('commit_sha') }),
    );
  });

  it('refuses a result file whose declared size is over the limit', () => {
    const zip = zipSync({ 'devdigest-result.json': strToU8('x'.repeat(5000)) });
    expect(() => parseArtifactZip(zip, 1000)).toThrow(expect.objectContaining({ statusCode: 422 }));
  });

  it('accepts a matching artifact', () => {
    expect(verify()).toEqual([]);
  });

  it('reports wrong repository id, SHA outside the PR, wrong attempt and wrong PR', () => {
    expect(verify({ repoIdFromGitHub: 41 })).toContain('repository id does not match');
    expect(verify({ prCommitShas: ['zzz'] })).toContain('commit is not in the pull request');
    expect(verify({ run: { ...run, runAttempt: 2 } })).toContain('run attempt does not match');
    expect(verify({ run: { ...run, pullRequestNumbers: [9] } })).toContain('pull request does not match the run');
    expect(verify({ installation: { repositoryId: 99 } })).toContain('repository id does not match the installation');
  });

  it('never puts artifact text in a reason', () => {
    const a = { ...artifact(), commit_sha: 'SECRET-TEXT' };
    expect(verify({ artifact: a }).join(' ')).not.toContain('SECRET-TEXT');
  });

  it('derives blockers from verdict and ciFailOn', () => {
    const a = artifact();
    // expect: critical -> 1, warning -> 2, any -> 3, never -> 0
    expect([computeBlockers(a, 'critical'), computeBlockers(a, 'warning'), computeBlockers(a, 'any'), computeBlockers(a, 'never')]).toEqual([1, 2, 3, 0]);
    expect(computeBlockers({ ...a, verdict: 'approve' }, 'any')).toBe(0);
    expect(computeBlockers({ ...a, verdict: 'request_changes' }, 'any')).toBe(3);
  });

  it('maps status and builds a valid trace', () => {
    expect(toCiRunStatus({ findings_count: 0 })).toBe('no_findings');
    expect(toCiRunStatus({ findings_count: 2 })).toBe('succeeded');
    const trace = buildCiTrace({ artifact: artifact(), provider: 'openrouter', model: 'm' });
    expect(RunTrace.parse(trace).config).toMatchObject({ source: 'ci', version: 'deadbeef0000', model: 'm' });
    expect(trace.log.map((l) => l.msg)).toEqual(expect.arrayContaining(['commit_sha=abc']));
  });

  it('picks the newest non-expired result artifact', () => {
    const pick = pickResultArtifact([
      { id: 1, name: 'devdigest-result', sizeInBytes: 1, expired: false },
      { id: 3, name: 'devdigest-result', sizeInBytes: 1, expired: true },
      { id: 2, name: 'devdigest-result', sizeInBytes: 1, expired: false },
      { id: 9, name: 'other', sizeInBytes: 1, expired: false },
    ]);
    expect(pick?.id).toBe(2);
  });
});
