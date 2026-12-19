import { describe, it, expect } from 'vitest';
import { Container } from '../src/platform/container.js';
import { WorkConfigError, WorkProfileViolationError } from '../src/platform/errors.js';
import { NO_REPO_DATA, routeOf, routeOfError, type LlmContext } from '../src/platform/llm-routing.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { mapRoute, normalizeOwners, classifyRepo, combineProfiles } from '../src/modules/work-profile/helpers.js';
import { WORK_MODEL_DEFAULTS, type LLMProvider } from '@devdigest/shared';

const WS = 'ws-1';
const subject = (owner: string) => ({ owner, fullName: `${owner}/api`, forkCheck: 'not_fork' as const });
const ctx = (owner: string, tier: 'review' | 'cheap' = 'review', model = 'deepseek/deepseek-chat'): LlmContext => ({
  workspaceId: WS,
  repos: [subject(owner)],
  model,
  tier,
});

function setup(opts: { owners: string[]; secrets?: Record<string, string>; resolveRoute?: unknown }) {
  const owners = { current: opts.owners };
  const mocks = {
    openai: new MockLLMProvider('openai'),
    anthropic: new MockLLMProvider('anthropic'),
    openrouter: new MockLLMProvider('openai'),
  };
  const fakeProfile = {
    tokenClassFor: async () => 'personal' as const,
    resolveRoute:
      (opts.resolveRoute as never) ??
      (async (configured: { provider: never; model: string }, c: LlmContext) => {
        const o = normalizeOwners(owners.current);
        const cls = combineProfiles(c.repos.map((r) => classifyRepo(r, o)));
        return mapRoute({ profile: cls.profile, configured, tier: c.tier, workModels: WORK_MODEL_DEFAULTS, reason: cls.reason });
      }),
  };
  const container = new Container({} as never, {} as never, {
    secrets: new MockSecretsProvider(opts.secrets ?? { ANTHROPIC_API_KEY: 'k-FAKE' }),
    auth: {} as never,
    workProfile: fakeProfile as never,
    llm: mocks as unknown as Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>,
  });
  const total = (m: MockLLMProvider) => m.calls.length;
  return { container, mocks, owners, total };
}

const req = (model: string) => ({ model, messages: [{ role: 'user' as const, content: 'x' }] });

describe('container.llm routing + guard', () => {
  it('work + openrouter agent -> anthropic with the work model, other providers untouched (NF-1)', async () => {
    const { container, mocks, total } = setup({ owners: ['skillstown'] });
    const llm = await container.llm('openrouter', ctx('SkillsTown'));
    await llm.complete(req('deepseek/deepseek-chat'));
    // expected: anthropic mock got the remapped model, openrouter and openai got nothing
    expect((mocks.anthropic.calls[0]!.req as { model: string }).model).toBe(WORK_MODEL_DEFAULTS.review);
    expect(total(mocks.openrouter)).toBe(0);
    expect(total(mocks.openai)).toBe(0);
    expect(routeOf(llm)?.remappedFrom?.provider).toBe('openrouter');
    expect(llm.id).toBe('anthropic');
  });

  it('work + anthropic agent keeps its own model', async () => {
    const { container, mocks } = setup({ owners: ['skillstown'] });
    const llm = await container.llm('anthropic', ctx('skillstown', 'review', 'claude-opus-x'));
    await llm.complete(req('claude-opus-x'));
    // expected: own model, no remap
    expect((mocks.anthropic.calls[0]!.req as { model: string }).model).toBe('claude-opus-x');
    expect(routeOf(llm)?.remappedFrom).toBeNull();
  });

  it('personal keeps provider and model and carries a personal route', async () => {
    const { container, mocks } = setup({ owners: ['skillstown'] });
    const llm = await container.llm('openai', ctx('me', 'review', 'gpt-4.1'));
    await llm.complete(req('gpt-4.1'));
    // expected: openai called with the configured model
    expect((mocks.openai.calls[0]!.req as { model: string }).model).toBe('gpt-4.1');
    expect(routeOf(llm)?.profile).toBe('personal');
    expect(mocks.anthropic.calls).toHaveLength(0);
  });

  it('no ctx and NO_REPO_DATA behave as today (plain provider, no route)', async () => {
    const { container, mocks } = setup({ owners: ['skillstown'] });
    expect(await container.llm('openai')).toBe(mocks.openai);
    expect(await container.llm('openai', NO_REPO_DATA)).toBe(mocks.openai);
    expect(routeOf(mocks.openai)).toBeUndefined();
  });

  it('forced non-anthropic work route -> violation before any call (AC-16)', async () => {
    const forced = async () => ({ profile: 'work', provider: 'openrouter', model: 'm', remappedFrom: null, reason: null });
    const { container, mocks, total } = setup({ owners: [], resolveRoute: forced });
    const err = await container.llm('openrouter', ctx('SkillsTown')).catch((e) => e);
    // expected: 422 violation, route attached to the error, zero provider activity
    expect(err).toBeInstanceOf(WorkProfileViolationError);
    expect(routeOfError(err)?.profile).toBe('work');
    expect(total(mocks.openai) + total(mocks.anthropic) + total(mocks.openrouter)).toBe(0);
  });

  it('embedder(workCtx) -> violation, even with an embedder override', async () => {
    const { container } = setup({ owners: ['skillstown'] });
    await expect(container.embedder(ctx('SkillsTown'))).rejects.toBeInstanceOf(WorkProfileViolationError);
  });

  it('work without ANTHROPIC_API_KEY -> WorkConfigError naming it, no OpenRouter call', async () => {
    const mocks = { openrouter: new MockLLMProvider('openai') };
    const container = new Container({} as never, {} as never, {
      secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: 'k-FAKE' }),
      auth: {} as never,
      workProfile: {
        tokenClassFor: async () => 'work',
        resolveRoute: async (configured: { provider: never; model: string }, c: LlmContext) =>
          mapRoute({ profile: 'work', configured, tier: c.tier, workModels: WORK_MODEL_DEFAULTS }),
      } as never,
      llm: { openrouter: mocks.openrouter },
    });
    const err = await container.llm('openrouter', ctx('SkillsTown')).catch((e) => e);
    expect(err).toBeInstanceOf(WorkConfigError);
    expect(err.message).toContain('ANTHROPIC_API_KEY');
    expect(err.message).toContain('work repo');
    expect(mocks.openrouter.calls).toHaveLength(0);
  });

  it('changing work_owners between calls changes the route (AC-3)', async () => {
    const { container, owners } = setup({ owners: [] });
    const a = await container.llm('openrouter', ctx('SkillsTown'));
    owners.current = ['skillstown'];
    const b = await container.llm('openrouter', ctx('SkillsTown'));
    // expected: first personal, second work
    expect(routeOf(a)?.profile).toBe('personal');
    expect(routeOf(b)?.profile).toBe('work');
  });

  it('errors from a routed call carry the route', async () => {
    const { container, mocks } = setup({ owners: ['skillstown'] });
    mocks.anthropic.complete = async () => {
      throw new Error('boom');
    };
    const llm = await container.llm('openrouter', ctx('skillstown'));
    const err = await llm.complete(req('m')).catch((e) => e);
    expect(routeOfError(err)?.profile).toBe('work');
  });
});
