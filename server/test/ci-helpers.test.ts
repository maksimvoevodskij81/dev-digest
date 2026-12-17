import { describe, it, expect } from 'vitest';
import { nextWorkflowVersion, isOutOfDate, toInstallationDto, workflowHash, type CiInstallationRow } from '../src/modules/ci/helpers.js';

const row = (o: Partial<CiInstallationRow> = {}): CiInstallationRow => ({
  id: 'i1', workspaceId: 'w', agentId: 'a', repo: 'o/r', targetType: 'gha',
  installedAt: new Date('2026-01-01T00:00:00Z'), postAs: null, triggers: null, base: null, branch: null,
  prUrl: null, workflowPath: null, checkName: null, workflowVersion: 1, workflowHash: null,
  manifestHash: null, repositoryId: null, updatedAt: null, ...o,
});

describe('nextWorkflowVersion', () => {
  it('starts at 1, keeps the version for the same hash, +1 for a changed hash', () => {
    // expected: AC-25
    expect(nextWorkflowVersion(undefined, 'h')).toBe(1);
    expect(nextWorkflowVersion(row({ workflowHash: 'h' }), 'h')).toBe(1);
    expect(nextWorkflowVersion(row({ workflowHash: 'h', workflowVersion: 2 }), 'x')).toBe(3);
  });
});

describe('isOutOfDate', () => {
  it('is true only when both hashes are known and differ', () => {
    // expected: AC-53; an old row without a hash is not flagged
    expect(isOutOfDate('a', 'b')).toBe(true);
    expect(isOutOfDate('a', 'a')).toBe(false);
    expect(isOutOfDate(null, 'b')).toBe(false);
    expect(isOutOfDate('a', undefined)).toBe(false);
  });
});

describe('toInstallationDto', () => {
  it('gives safe fallbacks for an old row with null columns and bad jsonb', () => {
    // expected: no throw, defaults filled
    const dto = toInstallationDto(row({ triggers: 'garbage' }));
    expect(dto).toMatchObject({ post_as: 'github_review', base: 'main', branch: 'devdigest/ci', pr_url: null, out_of_date: false });
    expect(dto.triggers).toEqual(['opened', 'synchronize', 'reopened']);
    expect(dto.updated_at).toBe('2026-01-01T00:00:00.000Z');
  });
  it('flags out_of_date when the manifest hash differs', () => {
    expect(toInstallationDto(row({ manifestHash: 'a', triggers: ['opened'] }), 'b')).toMatchObject({ out_of_date: true, triggers: ['opened'] });
  });
});

describe('workflowHash', () => {
  it('is stable and differs for different text', () => {
    expect(workflowHash('a')).toBe(workflowHash('a'));
    expect(workflowHash('a')).not.toBe(workflowHash('b'));
  });
});
