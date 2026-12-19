import { afterEach, describe, expect, it, vi } from 'vitest';
import { BriefService, resetBriefInFlight, type BriefDeps } from '../src/modules/brief/service.js';
import { Container } from '../src/platform/container.js';
import { loadConfig } from '../src/platform/config.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { classifyRepo, combineProfiles, mapRoute, normalizeOwners, type LlmContext } from '../src/modules/work-profile/helpers.js';
import { WorkProfileViolationError } from '../src/platform/errors.js';
import { WORK_MODEL_DEFAULTS, type LLMProvider } from '@devdigest/shared';
import type { Db } from '../src/db/client.js';

const GOOD = {
  summary: 'Adds a thing.',
  risks: [{ kind: 'logic', severity: 'medium', title: 'T', explanation: 'E', file_refs: ['src/a.ts'] }],
  review_focus: [{ file: 'src/a.ts', line: 2, reason: 'look' }],
};
const PATCH = '@@ -1,2 +1,3 @@ fn\n a\n+b\n c\n';

interface Opts {
  owner: string;
  owners?: string[];
  secrets?: Record<string, string>;
  /** Drop the anthropic override so the guard checks the key store. */
  noAnthropicOverride?: boolean;
  body?: string;
  resolveRoute?: unknown;
}

function setup(o: Opts) {
  const mocks = {
    openai: new MockLLMProvider('openai', { structuredSequence: [GOOD] }),
    anthropic: new MockLLMProvider('anthropic', { structuredSequence: [GOOD] }),
    openrouter: new MockLLMProvider('openai', { structuredSequence: [GOOD] }),
  };
  const ctxs: LlmContext[] = [];
  const workProfile = {
    tokenClassFor: async () => 'personal' as const,
    resolveRoute:
      (o.resolveRoute as never) ??
      (async (configured: { provider: never; model: string }, c: LlmContext) => {
        ctxs.push(c);
        const cls = combineProfiles(c.repos.map((r) => classifyRepo(r, normalizeOwners(o.owners ?? []))));
        return mapRoute({ profile: cls.profile, configured, tier: c.tier, workModels: WORK_MODEL_DEFAULTS, reason: cls.reason, enforced: normalizeOwners(o.owners ?? []).length > 0 });
      }),
  };
  const githubOwners: (string | undefined)[] = [];
  const github = { getIssue: async () => ({ number: 7, title: 'Issue', body: 'b', state: 'open' }) };
  const container = new Container(loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv), {} as Db, {
    secrets: new MockSecretsProvider(o.secrets ?? { ANTHROPIC_API_KEY: 'k-FAKE' }),
    auth: {} as never,
    workProfile: workProfile as never,
    llm: (o.noAnthropicOverride ? { openai: mocks.openai, openrouter: mocks.openrouter } : mocks) as unknown as Record<
      'openai' | 'anthropic' | 'openrouter',
      LLMProvider
    >,
    tokenizer: { count: (s: string) => Math.ceil(s.length / 4) },
  });
  vi.spyOn(container, 'github').mockImplementation(async (owner?: string) => {
    githubOwners.push(owner);
    return github as never;
  });
  let stored: unknown;
  const deps = {
    briefRepo: { getCached: async () => stored, upsert: async (_id: string, j: unknown) => void (stored = j) },
    reviewRepo: {
      getPull: async (ws: string) =>
        ws === 'ws' ? { id: 'pr1', repoId: 'r1', headSha: 'h1', title: 'T', body: o.body ?? 'desc' } : undefined,
      getPrFiles: async () => [{ path: 'src/a.ts', additions: 1, deletions: 0, patch: PATCH }],
      getRepo: async () => ({ id: 'r1', owner: o.owner, name: 'api', clonePath: null, forkParentOwner: null, forkCheck: 'not_fork' }),
      getIntent: async () => undefined,
    },
    blast: { get: async () => { throw new Error('no blast'); } },
    resolver: { resolveForAgent: async () => [] },
    agents: async () => [],
    resolveModel: async () => ({ provider: 'openrouter' as const, model: 'deepseek/deepseek-chat' }),
    now: () => new Date('2026-12-19T00:00:00Z'),
  } as unknown as Partial<BriefDeps>;
  const noLog = { info: () => undefined, warn: () => undefined };
  return { service: new BriefService(container, deps), mocks, ctxs, githubOwners, noLog, getStored: () => stored };
}

afterEach(() => resetBriefInFlight());

describe('BriefService work profile routing', () => {
  it('work PR -> anthropic haiku, meta profile work with remapped_from (AC-6, AC-17, AC-22)', async () => {
    const t = setup({ owner: 'SkillsTown', owners: ['skillstown'] });
    const res = await t.service.generate('ws', 'pr1', t.noLog);
    // expected: only anthropic was called, with the cheap work model
    const calls = t.mocks.anthropic.calls.filter((c) => c.method === 'completeStructured');
    expect(calls).toHaveLength(1);
    expect((calls[0]!.req as { model: string }).model).toBe(WORK_MODEL_DEFAULTS.cheap);
    expect(t.mocks.openrouter.calls).toHaveLength(0);
    expect(t.ctxs[0]!.tier).toBe('cheap');
    // expected: meta tells the profile and what was replaced
    const meta = res.meta!;
    expect(meta.profile).toBe('work');
    expect(meta.provider).toBe('anthropic');
    expect(meta.model).toBe(WORK_MODEL_DEFAULTS.cheap);
    expect(meta.remapped_from).toEqual({ provider: 'openrouter', model: 'deepseek/deepseek-chat' });
  });

  it('missing anthropic key -> error names ANTHROPIC_API_KEY and work repo (AC-16)', async () => {
    const t = setup({ owner: 'SkillsTown', owners: ['skillstown'], secrets: {}, noAnthropicOverride: true });
    // expected: the work message is kept, not rewritten to "No API key for ..."
    await expect(t.service.generate('ws', 'pr1', t.noLog)).rejects.toThrow(/ANTHROPIC_API_KEY.*work repo/);
    expect(t.mocks.openrouter.calls).toHaveLength(0);
  });

  it('violation keeps its message (AC-14)', async () => {
    const t = setup({
      owner: 'SkillsTown',
      resolveRoute: async () => ({ profile: 'work', provider: 'openai', model: 'm', remappedFrom: null, reason: null }),
    });
    // expected: 422 violation with the guard message
    await expect(t.service.generate('ws', 'pr1', t.noLog)).rejects.toBeInstanceOf(WorkProfileViolationError);
    expect(t.mocks.openai.calls).toHaveLength(0);
  });

  it('personal PR -> configured provider, meta personal, remapped_from null (AC-23)', async () => {
    const t = setup({ owner: 'me', owners: ['skillstown'] });
    const res = await t.service.generate('ws', 'pr1', t.noLog);
    // expected: openrouter (configured) used, nothing remapped
    expect(t.mocks.openrouter.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(res.meta!.profile).toBe('personal');
    expect(res.meta!.remapped_from).toBeNull();
    expect(res.meta!.model).toBe('deepseek/deepseek-chat');
  });

  it('linked issue is fetched with the issue owner token (AC-6)', async () => {
    const t = setup({ owner: 'me', body: 'See https://github.com/SkillsTown/other/issues/7' });
    await t.service.generate('ws', 'pr1', t.noLog);
    // expected: github() got the owner of the referenced issue, not the PR repo owner
    expect(t.githubOwners).toEqual(['SkillsTown']);
  });

  it('personal PR linking a work issue -> work route, anthropic only, work token (security)', async () => {
    const t = setup({
      owner: 'me',
      owners: ['skillstown'],
      body: 'See https://github.com/SkillsTown/secret/issues/12',
    });
    const res = await t.service.generate('ws', 'pr1', t.noLog);
    // expected: github() got the work owner, so the work token fetched the issue
    expect(t.githubOwners).toEqual(['SkillsTown']);
    // expected: the issue body went only to anthropic (work route), never to the personal provider
    expect(t.mocks.anthropic.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(t.mocks.openrouter.calls).toHaveLength(0);
    expect(t.mocks.openai.calls).toHaveLength(0);
    // expected: the route context carried the issue repo, and the run is marked work
    expect(t.ctxs[0]!.repos.map((r) => r.fullName)).toContain('SkillsTown/secret');
    expect(res.meta!.profile).toBe('work');
  });

  it('work PR linking a personal issue -> personal token for the issue, still work route', async () => {
    const t = setup({
      owner: 'SkillsTown',
      owners: ['skillstown'],
      body: 'See https://github.com/me/notes/issues/3',
    });
    const res = await t.service.generate('ws', 'pr1', t.noLog);
    // expected: github() got the personal owner for the personal issue
    expect(t.githubOwners).toEqual(['me']);
    // expected: the work PR still goes only to anthropic
    expect(t.mocks.anthropic.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(t.mocks.openrouter.calls).toHaveLength(0);
    expect(res.meta!.profile).toBe('work');
  });

  it('personal PR with "Fixes #3, see <SkillsTown/api issue URL>" -> work route (intent covers all refs)', async () => {
    const t = setup({ owner: 'me', owners: ['skillstown'], body: 'Fixes #3, see https://github.com/SkillsTown/api/issues/12' });
    const res = await t.service.generate('ws', 'pr1', t.noLog);
    // expected: the later foreign ref also joins the route context, not only the first linked issue
    expect(t.ctxs[0]!.repos.map((r) => r.fullName)).toContain('SkillsTown/api');
    // expected: the brief goes only to anthropic, never to openrouter
    expect(t.mocks.anthropic.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(t.mocks.openrouter.calls).toHaveLength(0);
    expect(res.meta!.profile).toBe('work');
  });
});
