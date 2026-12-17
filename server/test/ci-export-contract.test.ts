import { describe, it, expect } from 'vitest';
import { CiResultArtifact } from '@devdigest/shared/contracts/eval-ci.js';
import { CiExportRequest, CiResultArtifactStrict } from '@devdigest/shared/contracts/ci-export.js';

const identity = {
  repository_id: 1,
  repository: 'o/r',
  commit_sha: 'abc',
  run_id: 10,
  run_attempt: 1,
  run_url: 'https://github.com/o/r/actions/runs/10',
  manifest_version: 'abcdef123456',
};
const legacy = { findings_count: 2, cost_usd: 0.01, agent: 'a' };

describe('ci-export contract', () => {
  it('defaults triggers to opened + synchronize', () => {
    // AC-9: reopened is opt-in
    expect(CiExportRequest.parse({ repo: 'o/r' }).triggers).toEqual(['opened', 'synchronize']);
  });

  it('rejects an empty triggers list', () => {
    // AC-9: at least one trigger
    expect(CiExportRequest.safeParse({ repo: 'o/r', triggers: [] }).success).toBe(false);
  });

  it('strict artifact rejects a missing commit_sha', () => {
    // AC-38/AC-40: identity fields are mandatory on ingest
    const { commit_sha: _omit, ...noSha } = { ...legacy, ...identity };
    expect(CiResultArtifactStrict.safeParse(noSha).success).toBe(false);
    expect(CiResultArtifactStrict.safeParse({ ...legacy, ...identity }).success).toBe(true);
  });

  it('old runner artifact still parses as CiResultArtifact', () => {
    // AC-56: old fields keep their meaning
    expect(CiResultArtifact.safeParse(legacy).success).toBe(true);
  });
});
