import { describe, it, expect, vi } from 'vitest';
import type { ReviewInput } from '@devdigest/reviewer-core';
import { RunBus } from '../src/platform/sse.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { RoutedLlmProvider, withRoute } from '../src/platform/llm-routing.js';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { AgentRow, PullRow } from '../src/db/rows.js';
import { classifyRepo, combineProfiles, mapRoute, normalizeOwners, type LlmContext, type LlmRoute } from '../src/modules/work-profile/helpers.js';
import { WORK_MODEL_DEFAULTS } from '@devdigest/shared';
import type { RunTrace } from '@devdigest/shared';

const seenModels: string[] = [];
vi.mock('@devdigest/reviewer-core', async (orig) => {
  const real = await orig<typeof import('@devdigest/reviewer-core')>();
  return {
    ...real,
    reviewPullRequest: vi.fn(async (input: ReviewInput) => {
      seenModels.push(`${input.sessionId}=${input.model}`);
      return {
        review: { verdict: 'approve', summary: 'ok', score: 90, findings: [] },
        grounding: '0/0 passed',
        dropped: [],
        mode: 'single-pass',
        assembly: { system: 's', skills: null, memory: null, specs: null, user: 'u' },
        chunks: [],
        tokensIn: 1,
        tokensOut: 1,
        costUsd: null,
        raw: '{}',
      };
    }),
  };
});

const WORK_REMAP: LlmRoute = {
  profile: 'work',
  provider: 'anthropic',
  model: 'claude-sonnet-x',
  remappedFrom: { provider: 'openrouter', model: 'gpt-x' },
  reason: 'repo owner is in work owners',
};
const WORK_PLAIN: LlmRoute = { ...WORK_REMAP, model: 'claude-opus-y', remappedFrom: null };
const PERSONAL: LlmRoute = {
  profile: 'personal',
  provider: 'openrouter',
  model: 'gpt-x',
  remappedFrom: null,
  reason: null,
};

const PERSONAL_REMAP: LlmRoute = {
  profile: 'personal',
  provider: 'openrouter',
  model: 'anthropic/claude-sonnet-5-5',
  remappedFrom: { provider: 'anthropic', model: 'claude-x' },
  reason: null,
  enforced: true,
};

type Call = { runId: string; v: Record<string, unknown> };

function setup(routes: Record<string, LlmRoute | Error>, agentSpecs: { name: string; provider: string; model: string }[], extra: { body?: string | null; llm?: (provider: string, ctx: LlmContext) => Promise<unknown> } = {}) {
  const container = {
    runBus: new RunBus(),
    llm: extra.llm ?? (async (provider: string) => {
      const r = routes[provider]!;
      if (r instanceof Error) throw r;
      return new RoutedLlmProvider(new MockLLMProvider('anthropic'), r);
    }),
    tokenizer: { count: (s: string) => s.length },
    git: { diff: async () => ({ files: [{ path: 'a.ts', hunks: [] }] }) },
  } as unknown as Container;
  const completed: Call[] = [];
  const traces: Record<string, RunTrace> = {};
  const reviews: { model: string }[] = [];
  const repo = {
    markRunStarted: async () => true,
    insertReview: async (v: { model: string }) => {
      reviews.push(v);
      return { id: 'rv' };
    },
    insertFindings: async () => [],
    markReviewed: async () => undefined,
    completeAgentRun: async (runId: string, v: Record<string, unknown>) => {
      completed.push({ runId, v });
    },
    saveRunTrace: async (id: string, t: RunTrace) => {
      traces[id] = t;
    },
  } as unknown as ReviewRepository;
  const agents = { linkedSkills: async () => [] } as unknown as Container['agentsRepo'];
  const jobs = agentSpecs.map((a) => ({
    agent: { id: a.name, ...a, systemPrompt: 's', strategy: 'single-pass', ciFailOn: 'critical', repoIntel: false, version: 1 } as unknown as AgentRow,
    runId: `run-${a.name}`,
  }));
  const pull = { id: 'pr-1', repoId: 'r', number: 1, title: 't', base: 'main', headSha: 'h', body: extra.body ?? null } as unknown as PullRow;
  const exec = new ReviewRunExecutor(container, repo, agents, { resolveForAgent: async () => [] });
  const done = exec.executeRuns('ws', pull, { owner: 'o', name: 'n', fullName: 'o/n', forkCheck: 'not_fork' } as never, jobs);
  return { done, completed, traces, reviews, container };
}

describe('run executor: work profile routing', () => {
  it('two agents on a work repo: own effective model each, remap only on the openrouter one', async () => {
    seenModels.length = 0;
    const t = setup({ openrouter: WORK_REMAP, anthropic: WORK_PLAIN }, [
      { name: 'or', provider: 'openrouter', model: 'gpt-x' },
      { name: 'an', provider: 'anthropic', model: 'claude-opus-y' },
    ]);
    await t.done;
    const byRun = Object.fromEntries(t.completed.map((c) => [c.runId, c.v]));
    // remapped agent: effective model + remap source persisted on the run row
    expect(byRun['run-or']).toMatchObject({
      status: 'done',
      provider: 'anthropic',
      model: 'claude-sonnet-x',
      profile: 'work',
      remappedFromProvider: 'openrouter',
      remappedFromModel: 'gpt-x',
    });
    // non-remapped agent: work profile, no remap
    expect(byRun['run-an']).toMatchObject({ model: 'claude-opus-y', profile: 'work', remappedFromProvider: null, remappedFromModel: null });
    expect(t.traces['run-or']!.config).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-x', profile: 'work', remapped_from: { provider: 'openrouter', model: 'gpt-x' } });
    expect(t.traces['run-an']!.config).toMatchObject({ model: 'claude-opus-y', profile: 'work', remapped_from: null });
    // the engine and the review row get the effective model
    expect(seenModels.sort()).toEqual(['o/n#1:an=claude-opus-y', 'o/n#1:or=claude-sonnet-x']);
    expect(t.reviews.map((r) => r.model).sort()).toEqual(['claude-opus-y', 'claude-sonnet-x']);
    // Live Log line names the effective and configured route
    expect(t.traces['run-or']!.log.some((l) => l.msg.includes('profile: work - anthropic/claude-sonnet-x (configured openrouter/gpt-x)'))).toBe(true);
  });

  it('violation error: run failed with that text, trace profile work', async () => {
    const err = withRoute(new Error('Work repo data may only go to Anthropic'), { ...WORK_REMAP, provider: 'openrouter' });
    const t = setup({ openrouter: err as unknown as Error }, [{ name: 'or', provider: 'openrouter', model: 'gpt-x' }]);
    await t.done;
    expect(t.completed[0]!.v).toMatchObject({ status: 'failed', error: 'Work repo data may only go to Anthropic', profile: 'work' });
    expect(t.traces['run-or']!.config.profile).toBe('work');
  });

  it('personal run: profile personal, no remap, configured model', async () => {
    const t = setup({ openrouter: PERSONAL }, [{ name: 'or', provider: 'openrouter', model: 'gpt-x' }]);
    await t.done;
    expect(t.completed[0]!.v).toMatchObject({ profile: 'personal', provider: 'openrouter', model: 'gpt-x', remappedFromProvider: null });
    expect(t.traces['run-or']!.config).toMatchObject({ profile: 'personal', remapped_from: null, model: 'gpt-x' });
  });

  it('personal remap (owners set): row and trace show personal + remap (AC-33)', async () => {
    seenModels.length = 0;
    const t = setup({ anthropic: PERSONAL_REMAP }, [{ name: 'an', provider: 'anthropic', model: 'claude-x' }]);
    await t.done;
    // expected: effective OpenRouter model persisted, configured provider/model kept as remap source
    expect(t.completed[0]!.v).toMatchObject({
      status: 'done',
      profile: 'personal',
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-5-5',
      remappedFromProvider: 'anthropic',
      remappedFromModel: 'claude-x',
    });
    expect(t.traces['run-an']!.config).toMatchObject({
      profile: 'personal',
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-5-5',
      remapped_from: { provider: 'anthropic', model: 'claude-x' },
    });
    expect(seenModels).toEqual(['o/n#1:an=anthropic/claude-sonnet-5-5']);
  });

  it('personal PR with a work ref in the body -> agent route is work, openrouter gets no call (intent leak)', async () => {
    seenModels.length = 0;
    const ctxs: LlmContext[] = [];
    const openrouter = new MockLLMProvider('openai');
    const anthropic = new MockLLMProvider('anthropic');
    const owners = normalizeOwners(['skillstown']);
    const t = setup({}, [{ name: 'or', provider: 'openrouter', model: 'gpt-x' }], {
      body: 'Fixes #3, see https://github.com/SkillsTown/api/issues/12',
      llm: async (provider, ctx) => {
        ctxs.push(ctx);
        const cls = combineProfiles(ctx.repos.map((r) => classifyRepo(r, owners)));
        const route = mapRoute({
          profile: cls.profile,
          configured: { provider: provider as never, model: 'gpt-x' },
          tier: ctx.tier,
          workModels: WORK_MODEL_DEFAULTS,
          reason: cls.reason,
          enforced: true,
        });
        return new RoutedLlmProvider(route.profile === 'work' ? anthropic : openrouter, route);
      },
    });
    await t.done;
    // expected: the route context carries the foreign ref repo, so the work owner is seen
    expect(ctxs[0]!.repos.map((r) => r.fullName)).toContain('SkillsTown/api');
    // expected: the run is on the work profile through anthropic
    expect(t.completed[0]!.v).toMatchObject({ status: 'done', profile: 'work', provider: 'anthropic' });
    // expected: nothing was sent to the personal provider
    expect(openrouter.calls).toHaveLength(0);
  });
});
