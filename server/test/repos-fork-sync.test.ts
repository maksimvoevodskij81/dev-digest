import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RepoService } from '../src/modules/repos/service.js';
import { RepoRepository } from '../src/modules/repos/repository.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import type { Container } from '../src/platform/container.js';

/**
 * T5 — fork parent sync. Stub container records the `github(owner)` argument;
 * the repository is spied so no database is needed.
 */
function setup(opts: { fork?: { fork: boolean; parentOwner: string | null; sourceOwner?: string | null }; githubError?: boolean } = {}) {
  const owners: (string | undefined)[] = [];
  const gh = new MockGitHubClient(opts.fork ? { repoFork: opts.fork } : {});
  const container = {
    db: {},
    github: async (owner?: string) => {
      owners.push(owner);
      if (opts.githubError) throw new Error('GITHUB_TOKEN_WORK is not set');
      return gh;
    },
    git: { clone: async () => ({ path: '/tmp/clone' }) },
    jobs: { enqueue: async () => undefined },
  } as unknown as Container;
  return { service: new RepoService(container), owners };
}

let update: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  update = vi.spyOn(RepoRepository.prototype, 'updateForkInfo').mockResolvedValue(undefined);
  vi.spyOn(RepoRepository.prototype, 'updateClonePath').mockResolvedValue(undefined);
  vi.spyOn(RepoRepository.prototype, 'workspaceIdFor').mockResolvedValue('ws');
});
afterEach(() => vi.restoreAllMocks());

describe('RepoService fork sync', () => {
  it('clone job uses the URL owner token and stores not_fork', async () => {
    const { service, owners } = setup();
    await service.runCloneJob({ repoId: 'r1', owner: 'SkillsTown', name: 'api', url: '' });
    // expected: github() was asked for the owner of the repo, result stored
    expect(owners).toEqual(['SkillsTown']);
    expect(update).toHaveBeenCalledWith('r1', { forkParentOwner: null, forkSourceOwner: null, forkCheck: 'not_fork' });
  });

  it('stores the parent owner of a fork', async () => {
    const { service } = setup({ fork: { fork: true, parentOwner: 'SkillsTown', sourceOwner: 'SkillsTown' } });
    await service.syncForkInfo({ id: 'r2', owner: 'me', name: 'api' });
    // expected: fork with its parent and root; the fork's own owner token is used
    expect(update).toHaveBeenCalledWith('r2', {
      forkParentOwner: 'SkillsTown',
      forkSourceOwner: 'SkillsTown',
      forkCheck: 'fork',
    });
  });

  it('stores the fork root owner of a fork of a fork', async () => {
    const { service } = setup({ fork: { fork: true, parentOwner: 'friend', sourceOwner: 'SkillsTown' } });
    await service.syncForkInfo({ id: 'r6', owner: 'me', name: 'api' });
    // expected: the root owner is stored separately from the direct parent
    expect(update).toHaveBeenCalledWith('r6', {
      forkParentOwner: 'friend',
      forkSourceOwner: 'SkillsTown',
      forkCheck: 'fork',
    });
  });

  it('a GitHub error stores failed and does not throw', async () => {
    const { service } = setup({ githubError: true });
    await expect(service.syncForkInfo({ id: 'r3', owner: 'me', name: 'api' })).resolves.toBeUndefined();
    // expected: fail safe state
    expect(update).toHaveBeenCalledWith('r3', { forkParentOwner: null, forkSourceOwner: null, forkCheck: 'failed' });
  });

  it('skips the call when the check is already resolved', async () => {
    const { service, owners } = setup();
    await service.syncForkInfoIfNeeded({ id: 'r4', owner: 'me', name: 'api', forkCheck: 'not_fork' });
    await service.syncForkInfoIfNeeded({
      id: 'r4', owner: 'me', name: 'api', forkCheck: 'fork', forkSourceOwner: 'SkillsTown',
    });
    // expected: no GitHub call, nothing stored
    expect(owners).toEqual([]);
    expect(update).not.toHaveBeenCalled();
  });

  it('retries when pending or failed', async () => {
    const { service, owners } = setup();
    for (const forkCheck of ['pending', 'failed']) {
      await service.syncForkInfoIfNeeded({ id: 'r5', owner: 'me', name: 'api', forkCheck });
    }
    // expected: one call per unresolved check
    expect(owners).toEqual(['me', 'me']);
  });

  it('re-checks a fork row whose root owner was never stored', async () => {
    const { service, owners } = setup({ fork: { fork: true, parentOwner: 'friend', sourceOwner: 'SkillsTown' } });
    await service.syncForkInfoIfNeeded({
      id: 'r7', owner: 'me', name: 'api', forkCheck: 'fork', forkSourceOwner: null,
    });
    // expected: a fork checked before the root column existed is asked again, once
    expect(owners).toEqual(['me']);
    // expected: the root owner is now stored
    expect(update).toHaveBeenCalledWith('r7', {
      forkParentOwner: 'friend',
      forkSourceOwner: 'SkillsTown',
      forkCheck: 'fork',
    });
  });

  it('a fork whose root GitHub does not return is stored as checked-unknown and not asked again', async () => {
    const { service, owners } = setup({ fork: { fork: true, parentOwner: 'friend', sourceOwner: null } });
    await service.syncForkInfo({ id: 'r8', owner: 'me', name: 'api' });
    // expected: '' marks "root checked, not returned" (private or deleted root)
    expect(update).toHaveBeenCalledWith('r8', { forkParentOwner: 'friend', forkSourceOwner: '', forkCheck: 'fork' });
    await service.syncForkInfoIfNeeded({ id: 'r8', owner: 'me', name: 'api', forkCheck: 'fork', forkSourceOwner: '' });
    // expected: only the first call went to GitHub; the next PR list or poll does not ask again (NF-3)
    expect(owners).toEqual(['me']);
  });
});
