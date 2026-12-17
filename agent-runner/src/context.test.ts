import { describe, it, expect } from 'vitest';
import type { readFileSync } from 'node:fs';
import { resolvePrContext } from './context.js';

const SHA = 'b'.repeat(40);
const event = JSON.stringify({ pull_request: { number: 3, title: 't', body: 'b', head: { sha: SHA } } });
const readFile = (() => event) as unknown as typeof readFileSync;
const env = { GITHUB_REPOSITORY: 'acme/widgets', GITHUB_EVENT_PATH: '/e.json' };

describe('resolvePrContext (CI identity)', () => {
  it('reads head sha, repo id, run id/attempt, run url', () => {
    const ctx = resolvePrContext(
      {
        ...env,
        GITHUB_SHA: 'c'.repeat(40), // merge commit: must be ignored
        GITHUB_REPOSITORY_ID: '99',
        GITHUB_RUN_ID: '123',
        GITHUB_RUN_ATTEMPT: '2',
        GITHUB_SERVER_URL: 'https://github.com',
      },
      readFile,
    );
    expect(ctx.headSha).toBe(SHA);
    expect(ctx.repositoryId).toBe(99);
    expect(ctx.runId).toBe(123);
    expect(ctx.runAttempt).toBe(2);
    expect(ctx.runUrl).toBe('https://github.com/acme/widgets/actions/runs/123');
  });

  it('PR_HEAD_SHA overrides the event and DEVDIGEST_RUN_URL overrides the fallback', () => {
    const ctx = resolvePrContext(
      { ...env, PR_HEAD_SHA: 'd'.repeat(40), GITHUB_RUN_ID: '1', DEVDIGEST_RUN_URL: 'https://x/y' },
      readFile,
    );
    expect(ctx.headSha).toBe('d'.repeat(40));
    expect(ctx.runUrl).toBe('https://x/y');
  });

  it('local run without CI env leaves the fields out', () => {
    const ctx = resolvePrContext({ GITHUB_REPOSITORY: 'a/b', PR_NUMBER: '1' });
    expect(ctx.runId).toBeUndefined();
    expect(ctx.repositoryId).toBeUndefined();
    expect(ctx.headSha).toBeUndefined();
    expect(ctx.runUrl).toBeUndefined();
  });

  it('rejects non-numeric ids and a bad sha', () => {
    expect(() => resolvePrContext({ ...env, GITHUB_RUN_ID: 'abc' }, readFile)).toThrow(/GITHUB_RUN_ID/);
    expect(() => resolvePrContext({ ...env, GITHUB_RUN_ATTEMPT: '0' }, readFile)).toThrow(/GITHUB_RUN_ATTEMPT/);
    expect(() => resolvePrContext({ ...env, PR_HEAD_SHA: 'xyz' }, readFile)).toThrow(/head sha/);
  });
});
