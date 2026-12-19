import { describe, it, expect } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WORK_MODEL_DEFAULTS, type LLMProvider } from '@devdigest/shared';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { Container } from '../src/platform/container.js';
import type { LlmContext } from '../src/platform/llm-routing.js';
import { ConventionsService } from '../src/modules/conventions/service.js';
import type { ConventionRepoRow, ConventionsRepository, InsertConvention, UpsertScan } from '../src/modules/conventions/repository.js';
import { classifyRepo, combineProfiles, mapRoute, normalizeOwners } from '../src/modules/work-profile/helpers.js';

const EXTRACTION = { candidates: [] };

async function run(owner: string) {
  const clone = await mkdtemp(join(tmpdir(), 'conv-wp-'));
  try {
    await writeFile(join(clone, 'tsconfig.json'), '{}');
    const mocks = {
      openai: new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: EXTRACTION } }),
      anthropic: new MockLLMProvider('anthropic', { structuredBySchema: { ConventionExtraction: EXTRACTION } }),
      openrouter: new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: EXTRACTION } }),
    };
    const ctxs: LlmContext[] = [];
    const workProfile = {
      tokenClassFor: async () => 'personal' as const,
      resolveRoute: async (configured: { provider: never; model: string }, c: LlmContext) => {
        ctxs.push(c);
        const cls = combineProfiles(c.repos.map((r) => classifyRepo({ ...r, forkCheck: 'not_fork' }, normalizeOwners(['skillstown']))));
        return mapRoute({ profile: cls.profile, configured, tier: c.tier, workModels: WORK_MODEL_DEFAULTS, reason: cls.reason, enforced: normalizeOwners(['skillstown']).length > 0 });
      },
    };
    const db = {
      select: () => ({ from: () => ({ where: async () => [] }) }),
      transaction: async (cb: (tx: unknown) => unknown) => cb({}),
    };
    const container = new Container({} as never, db as never, {
      secrets: new MockSecretsProvider({ ANTHROPIC_API_KEY: 'k-FAKE' }),
      auth: {} as never,
      workProfile: workProfile as never,
      llm: mocks as unknown as Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>,
      repoIntel: { getConventionSamples: async () => ['tsconfig.json'] } as never,
    });
    const scans: UpsertScan[] = [];
    const row: ConventionRepoRow = { id: 'r1', workspaceId: 'ws', owner, name: 'api', fullName: `${owner}/api`, clonePath: clone };
    const repo = {
      getRepo: async () => row,
      listByRepo: async () => [],
      getScan: async () => undefined,
      listByStatus: async () => [],
      lockRepoForScan: async () => {},
      deletePending: async () => {},
      insertMany: async (_: InsertConvention[]) => {},
      upsertScan: async (s: UpsertScan) => void scans.push(s),
    } as unknown as ConventionsRepository;
    await new ConventionsService(container, repo).extract('ws', 'r1');
    return { mocks, ctxs, scans };
  } finally {
    await rm(clone, { recursive: true, force: true });
  }
}

const reqModel = (m: MockLLMProvider) => (m.calls[0]!.req as { model: string }).model;

describe('ConventionsService work-profile routing', () => {
  it('work repo -> anthropic review model, scan records the effective model', async () => {
    const t = await run('SkillsTown');
    // expected: review tier (claude-sonnet-5-5) on anthropic, configured openai untouched
    expect(reqModel(t.mocks.anthropic)).toBe('claude-sonnet-5-5');
    expect(t.mocks.openai.calls).toHaveLength(0);
    expect(t.ctxs[0]).toMatchObject({ tier: 'review' });
    expect(t.scans[0]!.model).toBe('anthropic/claude-sonnet-5-5');
  });

  it('personal repo with owners set -> remapped to the OpenRouter personal review model (AC-29)', async () => {
    const t = await run('me');
    // expected: configured openai gpt-5.4 is replaced by the personal review default on openrouter, 0 openai calls
    expect(reqModel(t.mocks.openrouter)).toBe('anthropic/claude-sonnet-5-5');
    expect(t.mocks.openai.calls).toHaveLength(0);
    expect(t.mocks.anthropic.calls).toHaveLength(0);
    expect(t.scans[0]!.model).toBe('openrouter/anthropic/claude-sonnet-5-5');
  });
});
