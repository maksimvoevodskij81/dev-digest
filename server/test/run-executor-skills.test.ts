import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReviewInput } from '@devdigest/reviewer-core';
import { RunBus } from '../src/platform/sse.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { AgentRow, PullRow } from '../src/db/rows.js';

/**
 * Spec §4.4 / R5: the run executor passes ONLY linked + enabled skills, in link
 * order, as `### name (vN)` sections, and logs `skills: …` / `skills: none`.
 * The engine (`reviewPullRequest`) is mocked to capture its input — no LLM.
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

const skill = (name: string, version: number, enabled: boolean) => ({
  id: `id-${name}`,
  workspaceId: 'ws',
  name,
  description: '',
  type: 'security' as const,
  source: 'manual' as const,
  body: `${name} body`,
  enabled,
  version,
  evidenceFiles: null,
  createdAt: new Date(),
});

function setup(linked: ReturnType<typeof skill>[]) {
  const runBus = new RunBus();
  const container = {
    runBus,
    llm: async () => new MockLLMProvider('openai'),
    tokenizer: { count: (s: string) => s.length },
    git: { diff: async () => ({ files: [{ path: 'a.ts', hunks: [] }] }) },
  } as unknown as Container;
  const repo = {
    markRunStarted: async () => true,
    insertReview: async () => ({ id: 'review-1' }),
    insertFindings: async () => [],
    markReviewed: async () => undefined,
    completeAgentRun: async () => undefined,
    saveRunTrace: async () => undefined,
  } as unknown as ReviewRepository;
  const agents = {
    linkedSkills: async () => linked.map((s, order) => ({ skill: s, order })),
  } as unknown as Container['agentsRepo'];
  const agent = {
    id: 'agent-1',
    name: 'Security Reviewer',
    provider: 'openai',
    model: 'm',
    systemPrompt: 'sys',
    strategy: 'single-pass',
    ciFailOn: 'critical',
    repoIntel: false,
    version: 1,
  } as unknown as AgentRow;
  const pull = { id: 'pr-1', repoId: 'r', number: 1, title: 't', base: 'main', headSha: 'h', body: null } as unknown as PullRow;
  const repoRow = { owner: 'o', name: 'n' } as never;
  const exec = new ReviewRunExecutor(container, repo, agents, { resolveForAgent: async () => [] });
  return {
    run: () => exec.executeRuns('ws', pull, repoRow, [{ agent, runId: 'run-1' }]),
    log: () => runBus.buffer('run-1').map((e) => e.msg),
  };
}

describe('run executor — skills injection', () => {
  beforeEach(() => {
    captured.length = 0;
  });

  it('passes only enabled linked skills, in link order', async () => {
    const t = setup([
      skill('pr-quality-rubric', 1, true),
      skill('phantom-api-gate', 1, false),
      skill('secret-leakage-gate', 2, true),
    ]);
    await t.run();
    expect(captured).toHaveLength(1);
    expect(captured[0]!.skills).toEqual([
      '### pr-quality-rubric (v1)\npr-quality-rubric body',
      '### secret-leakage-gate (v2)\nsecret-leakage-gate body',
    ]);
    const expectedTokens = captured[0]!.skills!.join('\n\n').length;
    expect(t.log()).toContain(
      `skills: pr-quality-rubric@v1, secret-leakage-gate@v2 (${expectedTokens} tokens)`,
    );
  });

  it('omits skills and logs "skills: none" when nothing active is linked', async () => {
    const t = setup([skill('phantom-api-gate', 1, false)]);
    await t.run();
    expect(captured[0]!.skills).toBeUndefined();
    expect('skills' in captured[0]!).toBe(false);
    expect(t.log()).toContain('skills: none');
  });
});
