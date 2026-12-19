import { describe, expect, it, vi } from 'vitest';
import type { LLMProvider, StructuredRequest } from '@devdigest/shared';
import type { Container } from '../src/platform/container.js';
import { MissingKeyError, WorkConfigError } from '../src/platform/errors.js';
import { RoutedLlmProvider, withRoute, type LlmContext, type LlmRoute } from '../src/platform/llm-routing.js';
import { EvalRunService } from '../src/modules/eval/run-service.js';
import { UNKNOWN_SOURCE_REPO, evalLlmContext, freezeConfig, sourceReposOf } from '../src/modules/eval/helpers.js';

/**
 * Eval runs take their work context from the cases' source repos (AC-16, AC-17, AC-19).
 * In-memory fakes only: the container is replaced by an `llm` dep that mimics its routing.
 */

const WS = 'ws-1';
const AGENT = { kind: 'agent' as const, id: 'agent-1' };
const DIFF = ['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1,2 +1,3 @@', ' const a = 1;', '+const b = eval(x);', ' export {};'].join('\n');
const mustFind = { id: 'e1', kind: 'must_find' as const, file: 'src/a.ts', start_line: 2, end_line: 2, severity: null, category: null, note: null };

const WORK_ROUTE: LlmRoute = {
  profile: 'work',
  provider: 'anthropic',
  model: 'claude-sonnet-5-5',
  remappedFrom: { provider: 'openrouter', model: 'm-1' },
  reason: 'owner matches the work list',
};

const caseRow = (id: string, repo: string | null) => ({
  id,
  name: `case-${id}`,
  status: 'active',
  inputDiff: DIFF,
  inputMeta: { title: 'Add eval', body: 'PR body' },
  expectedOutput: { expectations: [mustFind], strict: false },
  source: repo === null ? { kind: 'manual', repo: null } : { kind: 'finding', repo },
});

class FakeLlm implements LLMProvider {
  models: string[] = [];
  constructor(readonly id: 'openrouter' | 'anthropic') {}
  async listModels() {
    return [];
  }
  async complete(): Promise<never> {
    throw new Error('complete not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>) {
    this.models.push(req.model);
    const data = { verdict: 'comment', summary: 's', score: 50, findings: [] } as T;
    return { data, model: req.model, tokensIn: 1, tokensOut: 1, costUsd: 0.01, raw: '{}', attempts: 1 };
  }
}

const PERSONAL_REMAP: LlmRoute = {
  profile: 'personal',
  provider: 'openrouter',
  model: 'anthropic/claude-sonnet-5-5',
  remappedFrom: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
  reason: null,
  enforced: true,
};

function setup(
  cases: ReturnType<typeof caseRow>[],
  opts: { anthropicKey?: boolean; enforced?: boolean; agentProvider?: string; agentModel?: string } = {},
) {
  const openrouter = new FakeLlm('openrouter');
  const anthropic = new FakeLlm('anthropic');
  const inserted: Record<string, unknown>[] = [];
  const finished: Record<string, unknown>[] = [];
  let run: Record<string, unknown> | undefined;
  const scheduled: (() => Promise<void>)[] = [];
  const calls: { provider: string; ctx: LlmContext | undefined }[] = [];

  const llm = vi.fn(async (provider: string, ctx: LlmContext) => {
    calls.push({ provider, ctx });
    // Mimics container.llm: a work repo in ctx routes to anthropic and needs its key.
    if (ctx && ctx.repos.some((r) => r.owner.toLowerCase() === 'skillstown' || r.fullName === UNKNOWN_SOURCE_REPO)) {
      if (opts.anthropicKey === false) {
        throw withRoute(new WorkConfigError('ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY is not configured; SkillsTown/x is a work repo'), WORK_ROUTE);
      }
      return new RoutedLlmProvider(anthropic, WORK_ROUTE) as LLMProvider;
    }
    // Owners set: a personal ctx of a non-OpenRouter agent is remapped to OpenRouter (AC-27), never anthropic.
    if (opts.enforced && provider !== 'openrouter') return new RoutedLlmProvider(openrouter, PERSONAL_REMAP) as LLMProvider;
    return openrouter as LLMProvider;
  });

  const repo = {
    ownerName: async () => 'Owner',
    caseSourceRepos: async () => sourceReposOf(cases),
    snapshotForRun: async () => ({
      datasetVersion: 1,
      cases,
      agent: { id: 'agent-1', name: 'Agent', provider: opts.agentProvider ?? 'openrouter', model: opts.agentModel ?? 'm-1', systemPrompt: 'P', strategy: 'single-pass', version: 3 },
      agentVersion: { version: 3 },
      linkedSkills: [],
      skill: undefined,
      hostLinksSkill: false,
      hostAgentName: 'Agent',
    }),
    insertRun: async (input: Record<string, unknown>) => {
      inserted.push(input);
      run = { ...input, id: 'run-1', startedAt: new Date('2026-12-09T10:00:00Z'), finishedAt: null, metrics: null, costUsd: null, durationMs: null, error: null };
      return run as never;
    },
    activeRunFor: async () => undefined as never,
    getRunStatus: async () => run?.status as never,
    getRun: async () => (run ? ({ ...run, ownerName: 'Owner' } as never) : undefined),
    setStatus: async (_ws: string, _id: string, status: string) => {
      if (run) run.status = status;
    },
    finish: async (_ws: string, _id: string, patch: Record<string, unknown>) => {
      finished.push(patch);
      if (run) run.status = patch.status;
      return true;
    },
    insertResults: async () => undefined,
    failInterrupted: async () => 0,
    interruptActiveBatches: async () => 0,
  };

  const svc = new EvalRunService({} as Container, {
    repo: repo as never,
    runInTx: (fn) => fn({} as never),
    schedule: (job) => scheduled.push(job),
    llm: llm as never,
    agents: { getById: async () => ({ id: 'agent-1', provider: opts.agentProvider ?? 'openrouter', model: opts.agentModel ?? 'm-1' }) as never },
  });
  return { svc, openrouter, anthropic, inserted, finished, scheduled, calls, llm };
}

describe('eval run: work profile from case source repos', () => {
  it('routes a run with a work-repo case and a manual case wholly to the work route', async () => {
    const t = setup([caseRow('c1', 'SkillsTown/x'), caseRow('c2', null)]);
    await t.svc.start(WS, AGENT, {});
    // AC-16, EC-9: the row stores the effective provider/model, the config the original ones.
    const row = t.inserted[0]!;
    expect(row.provider).toBe('anthropic');
    expect(row.model).toBe('claude-sonnet-5-5');
    const config = row.config as Record<string, unknown>;
    expect(config.profile).toBe('work');
    expect(config.remapped_from).toEqual({ provider: 'openrouter', model: 'm-1' });
    expect(config.source_repos).toEqual(['SkillsTown/x']);

    await t.scheduled[0]!();
    // AC-19: both cases (also the manual one) ran on anthropic, nothing went to OpenRouter.
    expect(t.openrouter.models).toHaveLength(0);
    expect(t.anthropic.models).toEqual(['claude-sonnet-5-5', 'claude-sonnet-5-5']);
    // execute builds its context from the frozen source repos.
    const last = t.calls[t.calls.length - 1]!;
    expect(last.provider).toBe('anthropic');
    expect(last.ctx?.repos.map((r) => r.fullName)).toEqual(['SkillsTown/x']);
    expect(last.ctx?.workspaceId).toBe(WS);
  });

  it('keeps a run with only manual cases personal and unchanged', async () => {
    const t = setup([caseRow('c1', null)]);
    await t.svc.start(WS, AGENT, {});
    const row = t.inserted[0]!;
    // AC-17, AC-23: owners empty -> personal run, no routing fields in the config (the ctx is still passed).
    expect(row.provider).toBe('openrouter');
    expect(row.model).toBe('m-1');
    const config = row.config as Record<string, unknown>;
    expect(config).not.toHaveProperty('profile');
    expect(config).not.toHaveProperty('remapped_from');
    // a manual-only run freezes an empty repo list, so execute never re-reads live cases
    expect(config.source_repos).toEqual([]);
    await t.scheduled[0]!();
    expect(t.openrouter.models).toEqual(['m-1']);
    // AC-27: every call carries a ctx; a manual-only run has no repos.
    expect(t.calls.length).toBeGreaterThan(0);
    expect(t.calls.every((c) => c.ctx?.repos.length === 0)).toBe(true);
  });

  it('owners set + manual-only run on an anthropic agent -> frozen personal OpenRouter route (AC-27, EC-23)', async () => {
    const t = setup([caseRow('c1', null)], { enforced: true, agentProvider: 'anthropic', agentModel: 'claude-sonnet-5-5' });
    await t.svc.start(WS, AGENT, {});
    const row = t.inserted[0]!;
    // expected: effective provider/model on the row, the original ones in remapped_from
    expect(row.provider).toBe('openrouter');
    expect(row.model).toBe('anthropic/claude-sonnet-5-5');
    const config = row.config as Record<string, unknown>;
    expect(config.profile).toBe('personal');
    expect(config.remapped_from).toEqual({ provider: 'anthropic', model: 'claude-sonnet-5-5' });
    await t.scheduled[0]!();
    // expected: the case ran on OpenRouter with the remapped model, nothing went to anthropic
    expect(t.anthropic.models).toHaveLength(0);
    expect(t.openrouter.models).toEqual(['anthropic/claude-sonnet-5-5']);
  });

  it('fails the start with the work message when the anthropic key is missing', async () => {
    const t = setup([caseRow('c1', 'SkillsTown/x')], { anthropicKey: false });
    // AC-23: the message names the work repo and ANTHROPIC_API_KEY, not the OpenRouter key.
    const err = await t.svc.start(WS, AGENT, {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MissingKeyError);
    expect((err as Error).message).toContain('ANTHROPIC_API_KEY');
    expect(t.inserted).toHaveLength(0);
  });

  it('keeps the work message when execute cannot build the provider', async () => {
    const t = setup([caseRow('c1', 'SkillsTown/x')]);
    await t.svc.start(WS, AGENT, {});
    // The key disappears between start and execute.
    t.llm.mockImplementation(async () => {
      throw withRoute(new WorkConfigError('ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY is not configured; SkillsTown/x is a work repo'), WORK_ROUTE);
    });
    await t.scheduled[0]!();
    // AC-22: not rewritten to "No API key for anthropic".
    expect(t.finished[0]!.status).toBe('failed');
    expect(String(t.finished[0]!.error)).toContain('ANTHROPIC_API_KEY is not configured');
  });
});

// A finding case whose repo name was not stored: it holds a real PR diff.
const unknownRepoFindingCase = (id: string) => ({ ...caseRow(id, 'x/y'), source: { kind: 'finding', repo: null } });

describe('eval run: finding case without a stored repo (fail safe)', () => {
  it('routes the run to work, not manual', async () => {
    const t = setup([unknownRepoFindingCase('c1')]);
    await t.svc.start(WS, AGENT, {});
    const row = t.inserted[0]!;
    // expected: the repo-less finding case counts as work, so the run is remapped to anthropic
    expect(row.provider).toBe('anthropic');
    expect((row.config as Record<string, unknown>).source_repos).toEqual([UNKNOWN_SOURCE_REPO]);
    await t.scheduled[0]!();
    // expected: nothing went to OpenRouter
    expect(t.openrouter.models).toHaveLength(0);
    expect(t.anthropic.models).toHaveLength(1);
  });

  it('execute reads source repos from the cases when the run has no source_repos (queued before deploy)', async () => {
    const t = setup([caseRow('c1', 'SkillsTown/x')]);
    await t.svc.start(WS, AGENT, {});
    // simulate an old queued run: config has no source_repos
    delete (t.inserted[0]!.config as Record<string, unknown>).source_repos;
    await t.scheduled[0]!();
    const last = t.calls[t.calls.length - 1]!;
    // expected: the repos came from the cases, so the work route was used
    expect(last.ctx?.repos.map((r) => r.fullName)).toEqual(['SkillsTown/x']);
    expect(t.openrouter.models).toHaveLength(0);
  });
});

describe('eval run: queued run keeps its frozen route', () => {
  it('a SkillsTown case added after queueing does not re-route a manual-only run', async () => {
    const cases = [caseRow('c1', null)];
    const t = setup(cases, { enforced: true, agentProvider: 'anthropic', agentModel: 'claude-sonnet-5-5' });
    await t.svc.start(WS, AGENT, {});
    // the run froze an empty repo list (manual only)
    expect((t.inserted[0]!.config as Record<string, unknown>).source_repos).toEqual([]);
    // a work case appears while the run waits in the queue
    cases.push(caseRow('c2', 'SkillsTown/x'));
    await t.scheduled[0]!();
    // expected: execute used the frozen (personal) route, not the live cases: OpenRouter only, nothing on anthropic
    expect(t.anthropic.models).toHaveLength(0);
    expect(t.openrouter.models).toEqual(['anthropic/claude-sonnet-5-5']);
    const last = t.calls[t.calls.length - 1]!;
    // expected: the provider context had no repos
    expect(last.ctx?.repos).toEqual([]);
  });
});

describe('eval helpers for the work profile', () => {
  it('sourceReposOf maps a repo-less finding case to the unknown repo, a manual one to nothing', () => {
    expect(sourceReposOf([{ source: { kind: 'finding', repo: null } }, { source: { kind: 'manual', repo: null } }])).toEqual([UNKNOWN_SOURCE_REPO]);
  });

  it('sourceReposOf returns distinct sorted non-empty repos', () => {
    // manual / missing sources are ignored
    expect(
      sourceReposOf([{ source: { repo: 'b/x' } }, { source: { repo: 'a/y' } }, { source: { repo: 'b/x' } }, { source: { repo: null } }, { source: null }, { source: { repo: ' ' } }]),
    ).toEqual(['a/y', 'b/x']);
  });

  it('evalLlmContext takes the owner from the full name', () => {
    expect(evalLlmContext(WS, ['SkillsTown/x'], 'm')).toEqual({
      workspaceId: WS,
      repos: [{ owner: 'SkillsTown', fullName: 'SkillsTown/x' }],
      model: 'm',
      tier: 'review',
    });
  });

  it('freezeConfig freezes the effective route and source repos only when given', () => {
    const base = {
      agent: { id: 'a', provider: 'openrouter' as const, model: 'm-1', systemPrompt: 'p', strategy: 'single-pass' as const, version: 1 },
      linkedSkills: [],
    };
    const personal = freezeConfig(base);
    expect(personal.provider).toBe('openrouter');
    expect(personal).not.toHaveProperty('profile');
    // legacy callers that pass no source repos get no source_repos key
    expect(personal).not.toHaveProperty('source_repos');
    // an empty list is frozen as [] (manual only)
    expect(freezeConfig({ ...base, sourceRepos: [] }).source_repos).toEqual([]);
    const work = freezeConfig({
      ...base,
      route: { profile: 'work', provider: 'anthropic', model: 'claude-sonnet-5-5', remappedFrom: { provider: 'openrouter', model: 'm-1' } },
      sourceRepos: ['SkillsTown/x'],
    });
    expect(work).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5', profile: 'work', source_repos: ['SkillsTown/x'] });
  });
});
