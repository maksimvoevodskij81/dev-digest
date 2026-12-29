import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReviewInput } from '@devdigest/reviewer-core';
import type { Intent } from '@devdigest/shared';
import { RunBus } from '../src/platform/sse.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { AgentRow, PullRow } from '../src/db/rows.js';

/**
 * R5: the run executor computes the intent ONCE per executeRuns and passes the same
 * intent to every agent; a failing intent compute never fails the runs.
 * `reviewPullRequest` is mocked to capture its input.
 */

const captured: ReviewInput[] = [];
vi.mock('@devdigest/reviewer-core', async (orig) => {
  const real = await orig<typeof import('@devdigest/reviewer-core')>();
  return {
    ...real,
    reviewPullRequest: vi.fn(async (input: ReviewInput) => {
      captured.push(input);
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

const INTENT: Intent = { intent: 'Add caching', in_scope: ['cache'], out_of_scope: ['ui'] };

const agent = (id: string) =>
  ({
    id,
    name: `Agent ${id}`,
    provider: 'openai',
    model: 'm',
    systemPrompt: 'sys',
    strategy: 'single-pass',
    ciFailOn: 'critical',
    repoIntel: false,
    version: 1,
  }) as unknown as AgentRow;

function setup(opts: { storedIntent?: Intent; llmThrows?: boolean; emptyDiff?: boolean }) {
  const runBus = new RunBus();
  const llm = new MockLLMProvider('openai', { structuredBySchema: { Intent: INTENT } });
  const llmFactory = vi.fn(async (provider: string) => {
    if (opts.llmThrows && provider === 'openrouter') throw new Error('OPENROUTER_API_KEY missing');
    return llm;
  });
  const container = {
    runBus,
    llm: llmFactory,
    tokenizer: { count: (s: string) => s.length },
    git: { diff: async () => ({ files: opts.emptyDiff ? [] : [{ path: 'a.ts', hunks: [] }], raw: '' }) },
    db: { select: () => ({ from: () => ({ where: async () => [] }) }) },
    config: { externalFetchEnabled: false },
    github: async () => ({}),
  } as unknown as Container;
  const getIntent = vi.fn(async () => opts.storedIntent);
  const upsertIntent = vi.fn(async () => undefined);
  const completeAgentRun = vi.fn(async (..._args: unknown[]) => undefined);
  const repo = {
    markRunStarted: async () => true,
    insertReview: async () => ({ id: 'review-1' }),
    insertFindings: async () => [],
    markReviewed: async () => undefined,
    getPrFiles: async () => [],
    completeAgentRun,
    saveRunTrace: async () => undefined,
    getIntent,
    upsertIntent,
  } as unknown as ReviewRepository;
  const agents = { linkedSkills: async () => [] } as unknown as Container['agentsRepo'];
  const pull = { id: 'pr-1', repoId: 'r', number: 1, title: 'Add cache', base: 'main', headSha: 'h', body: null } as unknown as PullRow;
  const repoRow = { owner: 'o', name: 'n' } as never;
  const exec = new ReviewRunExecutor(container, repo, agents, { resolveForAgent: async () => [] });
  const jobs = [
    { agent: agent('a1'), runId: 'run-1' },
    { agent: agent('a2'), runId: 'run-2' },
  ];
  return {
    run: () => exec.executeRuns('ws', pull, repoRow, jobs),
    log: (runId: string) => runBus.buffer(runId).map((e) => e.msg),
    llm,
    upsertIntent,
    completeAgentRun,
  };
}

describe('run executor — intent injection', () => {
  beforeEach(() => {
    captured.length = 0;
  });

  it('computes intent once and passes the same intent to both agents', async () => {
    const t = setup({});
    await t.run();
    // Protects "compute ONCE per run": two agents must not trigger two classifier calls.
    expect(t.llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(t.upsertIntent).toHaveBeenCalledTimes(1);
    // Protects injection: every agent's review input carries the intent.
    expect(captured).toHaveLength(2);
    expect(captured[0]!.intent).toEqual(INTENT);
    expect(captured[1]!.intent).toEqual(INTENT);
  });

  it('reuses a stored intent without any LLM call', async () => {
    const t = setup({ storedIntent: INTENT });
    await t.run();
    // Protects cost: a stored pr_intent is reused by review runs.
    expect(t.llm.calls).toHaveLength(0);
    expect(captured.map((c) => c.intent)).toEqual([INTENT, INTENT]);
  });

  it('completes the runs without intent and logs "intent: skipped" when compute throws', async () => {
    const t = setup({ llmThrows: true });
    await t.run();
    // Protects resilience: a missing OpenRouter key must not fail the review runs.
    expect(captured).toHaveLength(2);
    for (const c of captured) {
      expect(c.intent).toBeUndefined();
      expect('intent' in c).toBe(false);
    }
    // Protects diagnosability: the skip reason is visible in each run's Live Log.
    expect(t.log('run-1').some((m) => m.startsWith('intent: skipped — OPENROUTER_API_KEY missing'))).toBe(true);
    expect(t.log('run-2').some((m) => m.startsWith('intent: skipped'))).toBe(true);
  });

  it('fails the runs when there is no diff, instead of approving unseen code', async () => {
    const t = setup({ emptyDiff: true });
    await t.run();
    // no agent is asked about an empty diff
    expect(captured).toHaveLength(0);
    // both runs end as failed and say why
    expect(t.completeAgentRun).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(t.completeAgentRun.mock.calls[0])).toMatch(/"status":"failed".*nothing was reviewed/);
  });

  it('streams the token-savings line into every run log', async () => {
    const t = setup({});
    await t.run();
    // Protects the log adapter (IntentLog -> runLog.info): savings land in each run's Live Log.
    expect(t.log('run-1').some((m) => m.startsWith('intent: input ~'))).toBe(true);
    expect(t.log('run-2').some((m) => m.startsWith('intent: input ~'))).toBe(true);
  });
});
