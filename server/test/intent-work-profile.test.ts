import { describe, it, expect, vi } from 'vitest';
import type { Intent, LLMProvider, UnifiedDiff } from '@devdigest/shared';
import { WORK_MODEL_DEFAULTS } from '@devdigest/shared';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { Container } from '../src/platform/container.js';
import type { LlmContext } from '../src/platform/llm-routing.js';
import { IntentService } from '../src/modules/intent/service.js';
import { classifyRepo, combineProfiles, mapRoute, normalizeOwners } from '../src/modules/work-profile/helpers.js';
import type { PullRow, ReviewRepository } from '../src/modules/reviews/repository.js';

const INTENT: Intent = { intent: 'Add caching', in_scope: ['cache'], out_of_scope: [] };
const DIFF = { files: [{ path: 'a.ts', hunks: [] }], raw: '@@ -1 +1 @@\n+x\n' } as unknown as UnifiedDiff;
const pull = { id: 'pr-1', repoId: 'r1', number: 1, title: 'Add cache', base: 'main', headSha: 'h', body: null } as unknown as PullRow;

function setup(opts: { owner: string; owners: string[]; secrets?: Record<string, string> }) {
  const issues: string[] = [];
  const mocks = {
    openai: new MockLLMProvider('openai'),
    openrouter: new MockLLMProvider('openai', { structuredBySchema: { Intent: INTENT } }),
    anthropic: new MockLLMProvider('anthropic', { structuredBySchema: { Intent: INTENT } }),
  };
  const githubOwners: string[] = [];
  const ctxs: LlmContext[] = [];
  const workProfile = {
    tokenClassFor: async () => 'personal' as const,
    resolveRoute: async (configured: { provider: never; model: string }, c: LlmContext) => {
      ctxs.push(c);
      const cls = combineProfiles(c.repos.map((r) => classifyRepo(r, normalizeOwners(opts.owners))));
      return mapRoute({ profile: cls.profile, configured, tier: c.tier, workModels: WORK_MODEL_DEFAULTS, reason: cls.reason, enforced: normalizeOwners(opts.owners).length > 0 });
    },
  };
  const db = { select: () => ({ from: () => ({ where: async () => [] }) }) };
  const container = new Container({ externalFetchEnabled: false } as never, db as never, {
    secrets: new MockSecretsProvider({ ANTHROPIC_API_KEY: 'k-FAKE' }),
    auth: {} as never,
    workProfile: workProfile as never,
    llm: mocks as unknown as Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>,
    tokenizer: { count: (s: string) => s.length } as never,
    git: { readFile: async () => '' } as never,
  });
  vi.spyOn(container, 'github').mockImplementation(async (o?: string) => {
    githubOwners.push(o ?? '');
    return {
      getIssue: async (r: { owner: string; name: string }, n: number) => {
        issues.push(`${r.owner}/${r.name}#${n}@${o ?? ''}`);
        return { number: n, title: 'Ref issue', body: 'ref body' };
      },
    } as never;
  });
  const repoRow = { id: 'r1', owner: opts.owner, name: 'api', fullName: `${opts.owner}/api`, forkCheck: 'not_fork', forkParentOwner: null };
  const repo = { getIntent: async () => undefined, upsertIntent: async () => undefined } as unknown as ReviewRepository;
  const service = new IntentService(container, repo);
  const log = { info: vi.fn(), warn: vi.fn() };
  return { service, mocks, githubOwners, issues, ctxs, repoRow: repoRow as never, log };
}

const structured = (m: MockLLMProvider) => m.calls.filter((c) => c.method === 'completeStructured');

describe('IntentService work-profile routing', () => {
  it('work repo + default intent model -> anthropic haiku, 0 openrouter calls, remap in the log (EC-7)', async () => {
    const t = setup({ owner: 'SkillsTown', owners: ['skillstown'] });
    await t.service.ensureForRun('ws', pull, t.repoRow, DIFF, t.log);
    // expected: only the anthropic mock was called, with the cheap work model
    expect(structured(t.mocks.openrouter)).toHaveLength(0);
    expect(structured(t.mocks.openai)).toHaveLength(0);
    expect((structured(t.mocks.anthropic)[0]!.req as { model: string }).model).toBe('claude-haiku-5-5');
    expect(t.ctxs[0]).toMatchObject({ tier: 'cheap', workspaceId: 'ws' });
    // expected: log line names the profile, the effective model and the configured one
    const line = t.log.info.mock.calls.map((c) => c[1] as string).find((m) => m?.startsWith('intent: profile work'));
    expect(line).toMatch(/^intent: profile work - anthropic\/claude-haiku-5-5 \(configured openrouter\//);
  });

  it('github refs use the repo owner (token by owner)', async () => {
    const t = setup({ owner: 'SkillsTown', owners: ['skillstown'] });
    await t.service.ensureForRun('ws', pull, t.repoRow, DIFF, t.log);
    // expected: github() was called with the owner, never without
    expect(t.githubOwners).toEqual(['SkillsTown']);
  });

  it('personal repo keeps the configured provider and logs no profile line', async () => {
    const t = setup({ owner: 'me', owners: ['skillstown'] });
    await t.service.ensureForRun('ws', pull, t.repoRow, DIFF, t.log);
    // expected: configured provider (openrouter) called, anthropic untouched
    expect(structured(t.mocks.openrouter)).toHaveLength(1);
    expect(structured(t.mocks.anthropic)).toHaveLength(0);
    // expected: openrouter model on an enforced personal route -> no remap, so no profile line of any kind (AC-29)
    expect(t.log.info.mock.calls.some((c) => String(c[1]).startsWith('intent: profile'))).toBe(false);
  });

  it('personal PR referencing a work issue -> work route and work token for that ref (security)', async () => {
    const t = setup({ owner: 'me', owners: ['skillstown'] });
    const p = { ...pull, body: 'Fixes https://github.com/SkillsTown/secret/issues/12' } as PullRow;
    await t.service.ensureForRun('ws', p, t.repoRow, DIFF, t.log);
    // expected: the work issue was fetched with the work owner's client
    expect(t.issues).toEqual(['SkillsTown/secret#12@SkillsTown']);
    // expected: its content went only to anthropic, never to the personal providers
    expect(structured(t.mocks.anthropic)).toHaveLength(1);
    expect(structured(t.mocks.openrouter)).toHaveLength(0);
    expect(structured(t.mocks.openai)).toHaveLength(0);
  });

  it('work PR referencing a personal issue -> personal owner token for that ref', async () => {
    const t = setup({ owner: 'SkillsTown', owners: ['skillstown'] });
    const p = { ...pull, body: 'See https://github.com/me/notes/issues/3' } as PullRow;
    await t.service.ensureForRun('ws', p, t.repoRow, DIFF, t.log);
    // expected: github() was called for the work PR owner and for the personal ref owner
    expect(t.githubOwners).toEqual(['SkillsTown', 'me']);
    // expected: the personal issue was fetched with the personal client
    expect(t.issues).toEqual(['me/notes#3@me']);
    // expected: the work PR stays on anthropic
    expect(structured(t.mocks.openrouter)).toHaveLength(0);
  });
});
