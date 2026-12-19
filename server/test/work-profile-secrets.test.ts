import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReviewInput } from '@devdigest/reviewer-core';
import { WORK_MODEL_DEFAULTS, type LLMProvider, type RunTrace } from '@devdigest/shared';
import { Container } from '../src/platform/container.js';
import { loadConfig } from '../src/platform/config.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { BriefService, resetBriefInFlight, type BriefDeps } from '../src/modules/brief/service.js';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { AgentRow, PullRow } from '../src/db/rows.js';
import { classifyRepo, combineProfiles, mapRoute, normalizeOwners, type LlmContext } from '../src/modules/work-profile/helpers.js';
import type { Db } from '../src/db/client.js';

// NF-5: no token or API key may reach a log line, a trace, a run row or an error message.
const FAKES = ['tok-work-FAKE-123', 'tok-personal-FAKE-456', 'sk-ant-FAKE-789'];
const SECRETS = { GITHUB_TOKEN_WORK: FAKES[0]!, GITHUB_TOKEN: FAKES[1]!, ANTHROPIC_API_KEY: FAKES[2]! };

vi.mock('@devdigest/reviewer-core', async (orig) => {
  const real = await orig<typeof import('@devdigest/reviewer-core')>();
  return {
    ...real,
    reviewPullRequest: vi.fn(async (_input: ReviewInput) => ({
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
    })),
  };
});

const GOOD = {
  summary: 'Adds a thing.',
  risks: [{ kind: 'logic', severity: 'medium', title: 'T', explanation: 'E', file_refs: ['src/a.ts'] }],
  review_focus: [{ file: 'src/a.ts', line: 2, reason: 'look' }],
};

function makeContainer(violation: boolean) {
  const mocks = {
    openai: new MockLLMProvider('openai', { structuredSequence: [GOOD] }),
    anthropic: new MockLLMProvider('anthropic', { structuredSequence: [GOOD] }),
    openrouter: new MockLLMProvider('openai', { structuredSequence: [GOOD] }),
  };
  const workProfile = {
    tokenClassFor: async () => 'work' as const,
    resolveRoute: async (configured: { provider: never; model: string }, c: LlmContext) => {
      // failing run: the route points at a provider work data may not reach (guard throws)
      if (violation) return { profile: 'work', provider: 'openai', model: 'm', remappedFrom: null, reason: 'owner match' };
      const cls = combineProfiles(c.repos.map((r) => classifyRepo(r, normalizeOwners(['skillstown']))));
      return mapRoute({ profile: cls.profile, configured, tier: c.tier, workModels: WORK_MODEL_DEFAULTS, reason: cls.reason });
    },
  };
  return new Container(loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv), {} as Db, {
    secrets: new MockSecretsProvider(SECRETS),
    auth: {} as never,
    workProfile: workProfile as never,
    llm: mocks as unknown as Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>,
    tokenizer: { count: (s: string) => s.length },
    git: { diff: async () => ({ files: [{ path: 'a.ts', hunks: [] }] }) } as never,
  });
}

function logSink() {
  const lines: unknown[] = [];
  const push = (obj: unknown, msg?: string) => void lines.push({ obj, msg });
  return { lines, logger: { info: push, warn: push, error: push, debug: push } };
}

async function runExecutor(violation: boolean) {
  const container = makeContainer(violation);
  const sink = logSink();
  const completed: unknown[] = [];
  const traces: RunTrace[] = [];
  const reviews: unknown[] = [];
  const repo = {
    markRunStarted: async () => true,
    insertReview: async (v: unknown) => (reviews.push(v), { id: 'rv' }),
    insertFindings: async () => [],
    markReviewed: async () => undefined,
    completeAgentRun: async (_id: string, v: unknown) => void completed.push(v),
    saveRunTrace: async (_id: string, t: RunTrace) => void traces.push(t),
  } as unknown as ReviewRepository;
  const agents = { linkedSkills: async () => [] } as unknown as Container['agentsRepo'];
  const agent = {
    id: 'a', name: 'a', provider: 'openrouter', model: 'gpt-x', systemPrompt: 's',
    strategy: 'single-pass', ciFailOn: 'critical', repoIntel: false, version: 1,
  } as unknown as AgentRow;
  const pull = { id: 'pr-1', repoId: 'r', number: 1, title: 't', base: 'main', headSha: 'h', body: null } as unknown as PullRow;
  const exec = new ReviewRunExecutor(container, repo, agents, { resolveForAgent: async () => [] });
  await exec.executeRuns(
    'ws', pull, { owner: 'SkillsTown', name: 'n', fullName: 'SkillsTown/n', forkCheck: 'not_fork' } as never,
    [{ agent, runId: 'run-a' }], sink.logger as never,
  );
  return { all: JSON.stringify({ lines: sink.lines, completed, traces, reviews }), completed };
}

async function runBrief(violation: boolean) {
  const container = makeContainer(violation);
  const sink = logSink();
  let stored: unknown;
  const deps = {
    briefRepo: { getCached: async () => stored, upsert: async (_id: string, j: unknown) => void (stored = j) },
    reviewRepo: {
      getPull: async () => ({ id: 'pr1', repoId: 'r1', headSha: 'h1', title: 'T', body: 'desc' }),
      getPrFiles: async () => [{ path: 'src/a.ts', additions: 1, deletions: 0, patch: '@@ -1,2 +1,3 @@ fn\n a\n+b\n c\n' }],
      getRepo: async () => ({ id: 'r1', owner: 'SkillsTown', name: 'api', clonePath: null, forkParentOwner: null, forkCheck: 'not_fork' }),
      getIntent: async () => undefined,
    },
    blast: { get: async () => { throw new Error('no blast'); } },
    resolver: { resolveForAgent: async () => [] },
    agents: async () => [],
    resolveModel: async () => ({ provider: 'openrouter' as const, model: 'deepseek/deepseek-chat' }),
    now: () => new Date('2026-12-19T00:00:00Z'),
  } as unknown as Partial<BriefDeps>;
  let result: unknown;
  let error = '';
  try {
    result = await new BriefService(container, deps).generate('ws', 'pr1', sink.logger as never);
  } catch (e) {
    error = e instanceof Error ? `${e.name}: ${e.message}\n${e.stack ?? ''}` : String(e);
  }
  return { all: JSON.stringify({ lines: sink.lines, result, stored }), error };
}

const expectClean = (text: string) => {
  for (const f of FAKES) expect(text).not.toContain(f);
};

afterEach(() => resetBriefInFlight());

describe('work profile: secrets never leak (NF-5)', () => {
  it('executor, passing work run: logs, trace, run row and review row are clean', async () => {
    const r = await runExecutor(false);
    // expected: the run succeeded, and the output holds none of the fake secrets
    expect(r.completed[0]).toMatchObject({ status: 'done', profile: 'work' });
    expectClean(r.all);
  });

  it('executor, failing work run: error text, logs and trace are clean', async () => {
    const r = await runExecutor(true);
    // expected: the run failed on the guard, and the output holds none of the fake secrets
    expect(r.completed[0]).toMatchObject({ status: 'failed', profile: 'work' });
    expectClean(r.all);
  });

  it('brief, passing work run: result, meta and logs are clean', async () => {
    const r = await runBrief(false);
    // expected: no error, and no fake secret anywhere in the output
    expect(r.error).toBe('');
    expectClean(r.all);
  });

  it('brief, failing work run: error message, stack and logs are clean', async () => {
    const r = await runBrief(true);
    // expected: the guard error surfaced, and it holds none of the fake secrets
    expect(r.error).toContain('Work repo data may only go to Anthropic');
    expectClean(r.error);
    expectClean(r.all);
  });
});
