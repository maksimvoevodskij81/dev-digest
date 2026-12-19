import { describe, it, expect } from 'vitest';
import { Container } from '../src/platform/container.js';
import { WorkConfigError } from '../src/platform/errors.js';
import { MockSecretsProvider, MockGitHubClient } from '../src/adapters/mocks.js';
import { tokenClassFor } from '../src/modules/work-profile/helpers.js';
import type { GitHubClient } from '@devdigest/shared';

const PERSONAL = 'tok-personal-FAKE';
const WORK = 'tok-work-FAKE';

function setup(owners: string[], secrets: Record<string, string> = { GITHUB_TOKEN: PERSONAL, GITHUB_TOKEN_WORK: WORK }) {
  const store = { ...secrets };
  const secretsProvider = new MockSecretsProvider(store);
  const built: string[] = [];
  const container = new Container({} as never, {} as never, {
    secrets: secretsProvider,
    auth: {} as never,
    workProfile: {
      tokenClassFor: async (o: string) => tokenClassFor(o, owners),
      classify: async () => ({ profile: 'personal' as const, reason: null }),
      resolveRoute: async (configured: { provider: never; model: string }) => ({ profile: 'personal' as const, provider: configured.provider, model: configured.model, remappedFrom: null, reason: null }),
    } as never,
    githubFactory: (token): GitHubClient => {
      built.push(token);
      return new MockGitHubClient();
    },
  });
  return { container, built, store };
}

describe('container github token by owner', () => {
  it('uses the work token for a work owner, the personal token otherwise', async () => {
    const { container, built } = setup(['skillstown']);
    await container.github('SkillsTown');
    await container.github('someone');
    // expected: one client per class, each built with its own token
    expect(built).toEqual([WORK, PERSONAL]);
  });

  it('uses the personal token for everything when the owner list is empty (AC-4)', async () => {
    const { container, built } = setup([]);
    await container.github('SkillsTown');
    expect(built).toEqual([PERSONAL]);
  });

  it('caches one client per token class (AC-9)', async () => {
    const { container, built } = setup(['skillstown']);
    const a = await container.github('skillstown');
    const b = await container.github('SKILLSTOWN');
    const c = await container.github('other');
    // expected: same instance for the same class, different across classes
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(built).toHaveLength(2);
  });

  it('picks up a new secret after invalidateSecretCaches', async () => {
    const { container, built, store } = setup(['skillstown']);
    await container.github('skillstown');
    store.GITHUB_TOKEN_WORK = 'tok-work-NEW-FAKE';
    container.invalidateSecretCaches();
    await container.github('skillstown');
    expect(built).toEqual([WORK, 'tok-work-NEW-FAKE']);
  });

  it('throws naming GITHUB_TOKEN_WORK, never leaks a token, never falls back (AC-11)', async () => {
    const { container, built } = setup(['skillstown'], { GITHUB_TOKEN: PERSONAL });
    const err = await container.github('skillstown').catch((e) => e);
    expect(err).toBeInstanceOf(WorkConfigError);
    expect(err.message).toContain('GITHUB_TOKEN_WORK');
    expect(err.message).not.toContain(PERSONAL);
    expect(err.details).toEqual({ secret: 'GITHUB_TOKEN_WORK' });
    // expected: the personal token was never handed to a client
    expect(built).toEqual([]);
  });

  it('keeps the old personal message when GITHUB_TOKEN is missing (EC-5)', async () => {
    const { container } = setup(['skillstown'], { GITHUB_TOKEN_WORK: WORK });
    await expect(container.github('someone')).rejects.toThrow('GITHUB_TOKEN is not configured');
  });

  it('no owner = today: personal token', async () => {
    const { container, built } = setup(['skillstown']);
    await container.github();
    expect(built).toEqual([PERSONAL]);
  });

  it('githubForClass builds the requested class', async () => {
    const { container, built } = setup([]);
    await container.githubForClass('work');
    expect(built).toEqual([WORK]);
  });
});

describe('container git token by owner', () => {
  it('work owner -> work token (AC-7/8)', async () => {
    const { container } = setup(['skillstown']);
    expect(await container.gitTokenFor('SkillsTown')).toBe(WORK);
  });

  it('a fork owned by a personal account gets the personal token', async () => {
    const { container } = setup(['skillstown']);
    expect(await container.gitTokenFor('me')).toBe(PERSONAL);
  });

  it('work owner without a work token throws, no fallback', async () => {
    const { container } = setup(['skillstown'], { GITHUB_TOKEN: PERSONAL });
    await expect(container.gitTokenFor('skillstown')).rejects.toThrow('GITHUB_TOKEN_WORK');
  });
});
