import { describe, it, expect } from 'vitest';
import type { Finding } from '@devdigest/shared';
import { CiResultArtifactStrict } from '@devdigest/shared/contracts/ci-export.js';
import { buildResultArtifact, manifestHash } from './artifact.js';

const FINDING: Finding = {
  id: 'f1',
  severity: 'CRITICAL',
  category: 'security',
  title: 'x',
  file: 'a.ts',
  start_line: 1,
  end_line: 1,
  rationale: 'r',
  confidence: 0.9,
  kind: 'finding',
};

const SHA = 'a'.repeat(40);
const base = {
  findings: [FINDING],
  costUsd: 0.01,
  durationMs: 10,
  agent: 'Sec',
  prNumber: 7,
  verdict: 'REQUEST_CHANGES',
  model: 'm/x',
  manifestVersion: 'abcdef012345',
  repository: 'acme/widgets',
  repositoryId: 5,
  commitSha: SHA,
  runId: 11,
  runAttempt: 2,
  runUrl: 'https://github.com/acme/widgets/actions/runs/11',
};

describe('buildResultArtifact', () => {
  it('artifact passes CiResultArtifactStrict', () => {
    const a = buildResultArtifact(base);
    expect(CiResultArtifactStrict.safeParse(a).success).toBe(true);
    expect(a.verdict).toBe('REQUEST_CHANGES');
    expect(a.commit_sha).toBe(SHA);
  });

  it('artifact has no secret value', () => {
    const key = 'sk-or-v1-supersecretvalue';
    process.env.OPENROUTER_API_KEY = key;
    try {
      const json = JSON.stringify(buildResultArtifact(base));
      expect(json).not.toContain(key);
      expect(json).not.toContain('sk-or-');
    } finally {
      delete process.env.OPENROUTER_API_KEY;
    }
  });

  it('local run: identity fields are left out, still valid as V2', () => {
    const { repositoryId: _a, commitSha: _b, runId: _c, runAttempt: _d, runUrl: _e, ...local } = base;
    const a = buildResultArtifact(local);
    expect(a).not.toHaveProperty('run_id');
    expect(a).not.toHaveProperty('commit_sha');
  });

  it('manifestHash is 12 hex chars of sha256 over the bytes', () => {
    // sha256("abc") = ba7816bf8f01...
    expect(manifestHash('abc')).toBe('ba7816bf8f01');
    expect(manifestHash(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01');
  });
});
