import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReviewInput } from '@devdigest/reviewer-core';
import { RunBus } from '../src/platform/sse.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { AgentRow, PullRow } from '../src/db/rows.js';

/** Parallel pool (limit 3): the engine is mocked with a deferred promise per agent. */

const gates = new Map<string, () => void>();
let inFlight = 0;
let maxInFlight = 0;
let failName = '';
vi.mock('@devdigest/reviewer-core', async (orig) => {
  const real = await orig<typeof import('@devdigest/reviewer-core')>();
  return {
    ...real,
    reviewPullRequest: vi.fn(async (input: ReviewInput) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise<void>((res) => gates.set(input.sessionId!, res));
      inFlight--;
      if (input.sessionId!.endsWith(`:${failName}`)) throw new Error('boom');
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

const tick = () => new Promise((r) => setTimeout(r, 0));
const release = (name: string) => gates.get(`o/n#1:${name}`)!();

function setup(opts: { diffFails?: boolean; cancelled?: string[] } = {}) {
  const diff = vi.fn(async () => {
    if (opts.diffFails) throw new Error('no diff');
    return { files: [{ path: 'a.ts', hunks: [] }] };
  });
  const container = {
    runBus: new RunBus(),
    llm: async () => new MockLLMProvider('openai'),
    tokenizer: { count: (s: string) => s.length },
    git: { diff },
  } as unknown as Container;
  const started: string[] = [];
  const completed: Record<string, string> = {};
  const repo = {
    markRunStarted: async (_ws: string, id: string) => {
      started.push(id);
      return !opts.cancelled?.includes(id);
    },
    insertReview: async () => ({ id: 'rv' }),
    insertFindings: async () => [],
    markReviewed: async () => undefined,
    completeAgentRun: async (id: string, v: { status: string }) => {
      completed[id] = v.status;
    },
    saveRunTrace: async () => undefined,
  } as unknown as ReviewRepository;
  const agents = { linkedSkills: async () => [] } as unknown as Container['agentsRepo'];
  const jobs = ['a', 'b', 'c', 'd', 'e'].map((n) => ({
    agent: { id: n, name: n, provider: 'openai', model: 'm', systemPrompt: 's', strategy: 'single-pass', ciFailOn: 'critical', repoIntel: false, version: 1 } as unknown as AgentRow,
    runId: `run-${n}`,
  }));
  const pull = { id: 'pr-1', repoId: 'r', number: 1, title: 't', base: 'main', headSha: 'h', body: null } as unknown as PullRow;
  const exec = new ReviewRunExecutor(container, repo, agents, { resolveForAgent: async () => [] });
  const done = exec.executeRuns('ws', pull, { owner: 'o', name: 'n' } as never, jobs);
  return { done, started, completed, diff };
}

describe('run executor: parallel pool', () => {
  beforeEach(() => {
    gates.clear();
    inFlight = 0;
    maxInFlight = 0;
    failName = '';
  });

  it('runs at most 3 agents at once; the rest start when a slot frees', async () => {
    const t = setup();
    await tick();
    await tick();
    // 5 jobs, limit 3: only the first three left the queue
    expect(t.started).toEqual(['run-a', 'run-b', 'run-c']);
    release('a');
    await tick();
    await tick();
    expect(t.started).toEqual(['run-a', 'run-b', 'run-c', 'run-d']);
    for (const n of ['b', 'c', 'd']) release(n);
    await tick();
    await tick();
    release('e');
    await t.done;
    expect(maxInFlight).toBe(3);
    expect(t.diff).toHaveBeenCalledTimes(1);
  });

  it('isolates a failing agent: the other four finish done', async () => {
    failName = 'c';
    const t = setup();
    const drain = setInterval(() => gates.forEach((r) => r()), 1);
    await t.done;
    clearInterval(drain);
    expect(t.completed).toEqual({ 'run-a': 'done', 'run-b': 'done', 'run-c': 'failed', 'run-d': 'done', 'run-e': 'done' });
  });

  it('a run cancelled while queued is skipped and never calls the LLM', async () => {
    const t = setup({ cancelled: ['run-d'] });
    const drain = setInterval(() => gates.forEach((r) => r()), 1);
    await t.done;
    clearInterval(drain);
    expect(gates.has('o/n#1:d')).toBe(false);
    expect(t.completed['run-d']).toBeUndefined();
  });

  it('a pre-work failure fails every run (failAll) and starts none', async () => {
    const t = setup({ diffFails: true });
    await t.done;
    expect(Object.values(t.completed)).toEqual(['failed', 'failed', 'failed', 'failed', 'failed']);
    expect(t.started).toEqual([]);
  });
});
