import { describe, expect, it, vi } from 'vitest';
import type { LLMProvider } from '@devdigest/shared';
import type { Container } from '../src/platform/container.js';
import { WorkConfigError } from '../src/platform/errors.js';
import { RoutedLlmProvider, withRoute, type LlmContext, type LlmRoute } from '../src/platform/llm-routing.js';
import { EvalEstimateService } from '../src/modules/eval/estimate-service.js';
import type { EstimateHistoryRow, RunAllCandidate } from '../src/modules/eval/repository.js';

/** AC-19: the estimate prices and key-checks the effective (work) model, not the configured one. */

const WORK_ROUTE: LlmRoute = {
  profile: 'work',
  provider: 'anthropic',
  model: 'claude-sonnet-5-5',
  remappedFrom: { provider: 'openrouter', model: 'm-1' },
  reason: 'owner matches the work list',
};

const agent: RunAllCandidate = {
  kind: 'agent',
  id: 'a1',
  name: 'Agent One',
  enabled: true,
  provider: 'openrouter',
  model: 'm-1',
  casesActive: 2,
  linkedAgents: [],
  latestRunHostId: null,
};

const hist = (model: string, costUsd: number): EstimateHistoryRow => ({
  runId: `r-${model}`,
  ownerKind: 'agent',
  ownerId: 'a1',
  model,
  scope: 'full',
  trials: 1,
  arms: 1,
  costUsd,
  durationMs: 1000,
  metrics: { cases_total: 2 },
  startedAt: new Date('2026-12-01T00:00:00Z'),
  ownerRank: 1,
  modelRank: 1,
});

// Personal route as the container returns it: with owners set (enforced) an anthropic agent is remapped.
const PERSONAL_PLAIN: LlmRoute = {
  profile: 'personal', provider: 'openrouter', model: 'm-1', remappedFrom: null, reason: null,
};
const PERSONAL_ENFORCED: LlmRoute = {
  profile: 'personal', provider: 'openrouter', model: 'anthropic/claude-sonnet-5-5',
  remappedFrom: { provider: 'openrouter', model: 'm-1' }, reason: null, enforced: true,
};

function setup(repos: string[], opts: { anthropicKey?: boolean; enforced?: boolean } = {}) {
  const histCalls: string[][] = [];
  const repo = {
    runAllCandidates: vi.fn(async () => [agent]),
    listCases: vi.fn(async () => []),
    listActive: vi.fn(async () => []),
    activeRunFor: vi.fn(async () => undefined),
    activeBatch: vi.fn(async () => undefined),
    estimateHistoryBulk: vi.fn(async (_ws: string, models: string[]) => {
      histCalls.push(models);
      return [hist('m-1', 1), hist('claude-sonnet-5-5', 0.2)].filter((h) => models.includes(h.model!));
    }),
    caseSourceRepos: vi.fn(async () => repos),
  };
  const llm = vi.fn(async (provider: string, ctx: LlmContext) => {
    if (ctx.repos.length === 0) {
      // Personal (manual cases): the ctx is always passed (AC-27).
      return new RoutedLlmProvider({ id: 'openrouter' } as LLMProvider, opts.enforced ? PERSONAL_ENFORCED : PERSONAL_PLAIN);
    }
    if (opts.anthropicKey === false) throw withRoute(new WorkConfigError('ANTHROPIC_API_KEY'), WORK_ROUTE);
    void provider;
    return new RoutedLlmProvider({ id: 'anthropic' } as LLMProvider, WORK_ROUTE);
  });
  const service = new EvalEstimateService({} as Container, { repo: repo as never, llm: llm as never });
  return { service, llm, histCalls };
}

describe('EvalEstimateService with a work source repo', () => {
  it('prices the effective anthropic model', async () => {
    const { service, histCalls } = setup(['SkillsTown/x']);
    const e = await service.estimate('ws', { kind: 'agent', id: 'a1' });
    // Remapped to the work route: provider/model are the effective ones, history is for that model.
    expect(e.provider).toBe('anthropic');
    expect(e.model).toBe('claude-sonnet-5-5');
    expect(e.blocking).toBeNull();
    expect(histCalls[0]).toEqual(['claude-sonnet-5-5']);
    expect(e.cost_usd).toBeCloseTo(0.2);
  });

  it('no anthropic key -> missingApiKey with the effective provider', async () => {
    const { service } = setup(['SkillsTown/x'], { anthropicKey: false });
    const e = await service.estimate('ws', { kind: 'agent', id: 'a1' });
    // The missing key is the work one, not the OpenRouter key.
    expect(e.provider).toBe('anthropic');
    expect(e.blocking?.reason).toBe('missing_api_key');
  });

  it('manual-only cases, no owners -> unchanged, personal ctx passed', async () => {
    const { service, llm } = setup([]);
    const e = await service.estimate('ws', { kind: 'agent', id: 'a1' });
    // Personal behaviour: configured provider/model priced; the probe still carries a ctx with repos [].
    expect(e.provider).toBe('openrouter');
    expect(e.model).toBe('m-1');
    expect(llm).toHaveBeenCalledWith('openrouter', expect.objectContaining({ repos: [] }));
  });

  it('manual-only cases, owners set -> prices the effective OpenRouter model (AC-27)', async () => {
    const { service, histCalls } = setup([], { enforced: true });
    const e = await service.estimate('ws', { kind: 'agent', id: 'a1' });
    // Enforced personal route: the remap target is priced, not the configured model.
    expect(e.provider).toBe('openrouter');
    expect(e.model).toBe('anthropic/claude-sonnet-5-5');
    expect(histCalls[0]).toEqual(['anthropic/claude-sonnet-5-5']);
  });

  it('planRunAll uses the effective model for a work owner', async () => {
    const { service } = setup(['SkillsTown/x']);
    const plan = await service.planRunAll('ws');
    // The plan row carries the effective provider/model.
    expect(plan.rows[0]?.estimate.provider).toBe('anthropic');
    expect(plan.rows[0]?.estimate.model).toBe('claude-sonnet-5-5');
  });
});
