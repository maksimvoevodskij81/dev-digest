import { describe, it, expect, vi } from 'vitest';
import type { Intent, StructuredRequest, StructuredResult, UnifiedDiff } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { IntentService } from '../src/modules/intent/service.js';
import { NotFoundError } from '../src/platform/errors.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository, PullRow } from '../src/modules/reviews/repository.js';

const LLM_INTENT: Intent = { intent: 'Add caching to the loader', in_scope: ['cache'], out_of_scope: ['ui'] };
const STORED: Intent = { intent: 'Stored intent', in_scope: ['a'], out_of_scope: [] };

const DIFF = {
  files: [{ path: 'a.ts', hunks: [] }],
  raw: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,3 @@\n+const secretCodeLine = 1;\n'.repeat(20),
} as unknown as UnifiedDiff;

const pullRow = (over: Partial<PullRow> = {}) =>
  ({ id: 'pr-1', repoId: 'r1', number: 1, title: 'Add cache', base: 'main', headSha: 'h', body: null, ...over }) as unknown as PullRow;
const repoRow = { id: 'r1', owner: 'o', name: 'n' } as never;

interface Opts {
  pull?: PullRow | null;
  stored?: Intent | undefined;
  githubRejects?: boolean;
  externalFetchEnabled?: boolean;
  llm?: MockLLMProvider;
}

function setup(opts: Opts = {}) {
  const llm = opts.llm ?? new MockLLMProvider('openai', { structuredBySchema: { Intent: LLM_INTENT } });
  const upsertIntent = vi.fn(async () => undefined);
  const getPrFiles = vi.fn(async () => []);
  const repo = {
    getPull: vi.fn(async () => (opts.pull === undefined ? pullRow() : opts.pull)),
    getRepo: vi.fn(async () => repoRow),
    getIntent: vi.fn(async () => opts.stored),
    upsertIntent,
    getPrFiles,
  } as unknown as ReviewRepository;
  const git = {
    diff: vi.fn(async () => DIFF),
    readFile: vi.fn(async () => 'PLAN-FILE-CONTENT-XYZ'),
  };
  const webFetch = { fetchText: vi.fn(async () => 'PAGE-CONTENT') };
  const container = {
    db: { select: () => ({ from: () => ({ where: async () => [] }) }) },
    config: { externalFetchEnabled: opts.externalFetchEnabled ?? true },
    llm: async () => llm,
    git,
    github: async () => {
      if (opts.githubRejects) throw new Error('no token');
      return {};
    },
    webFetch,
    tokenizer: { count: (s: string) => s.length },
  } as unknown as Container;
  const log = { info: vi.fn(), warn: vi.fn() };
  return { service: new IntentService(container, repo), llm, repo, upsertIntent, getPrFiles, git, webFetch, log };
}

const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');

describe('IntentService', () => {
  it('returns the stored intent without calling the LLM', async () => {
    const t = setup({ stored: STORED });
    const rec = await t.service.getOrCompute('ws', 'pr-1');
    // Protects cost: opening a PR with a stored intent must not re-run the classifier.
    expect(structuredCalls(t.llm)).toHaveLength(0);
    expect(rec).toEqual({ pr_id: 'pr-1', intent: 'Stored intent', in_scope: ['a'], out_of_scope: [] });
  });

  it('computes and stores an intent when none is stored', async () => {
    const t = setup();
    const rec = await t.service.getOrCompute('ws', 'pr-1');
    // Protects first-open computation: LLM result is persisted and returned.
    expect(t.upsertIntent).toHaveBeenCalledWith('pr-1', LLM_INTENT);
    expect(rec.intent).toBe(LLM_INTENT.intent);
  });

  it('recompute calls the LLM and upserts even when an intent is stored', async () => {
    const t = setup({ stored: STORED });
    const rec = await t.service.recompute('ws', 'pr-1');
    // Protects the Recompute button: stored intent must be overridden by a fresh extraction.
    expect(structuredCalls(t.llm)).toHaveLength(1);
    expect(t.upsertIntent).toHaveBeenCalledTimes(1);
    expect(rec.intent).toBe(LLM_INTENT.intent);
  });

  it('throws NotFoundError for an unknown PR', async () => {
    const t = setup({ pull: null });
    // Protects the 404 mapping for missing/foreign-workspace PRs.
    await expect(t.service.getOrCompute('ws', 'nope')).rejects.toBeInstanceOf(NotFoundError);
    expect(structuredCalls(t.llm)).toHaveLength(0);
  });

  it('still computes the intent when the GitHub client cannot be created', async () => {
    const t = setup({ githubRejects: true, pull: pullRow({ body: 'Fixes #12' }) });
    const rec = await t.service.getOrCompute('ws', 'pr-1');
    // Protects best-effort references: a missing GitHub token must not fail the intent (R3).
    expect(rec.intent).toBe(LLM_INTENT.intent);
    expect(t.upsertIntent).toHaveBeenCalled();
  });

  it('reads a referenced repo file and puts its content into the LLM message', async () => {
    const t = setup({ pull: pullRow({ body: 'Plan: [plan](docs/plans/x.md)' }) });
    await t.service.getOrCompute('ws', 'pr-1');
    // Protects reference resolution: plan content must reach the classifier.
    expect(t.git.readFile).toHaveBeenCalledWith({ owner: 'o', name: 'n' }, 'docs/plans/x.md');
    const req = structuredCalls(t.llm)[0]!.req as { messages: { content: string }[] };
    expect(req.messages.map((m) => m.content).join('\n')).toContain('PLAN-FILE-CONTENT-XYZ');
  });

  it('never calls webFetch when externalFetchEnabled is false', async () => {
    const t = setup({ externalFetchEnabled: false, pull: pullRow({ body: 'See https://example.com/spec' }) });
    await t.service.getOrCompute('ws', 'pr-1');
    // Protects the SSRF kill switch (INTENT_EXTERNAL_FETCH_ENABLED=false).
    expect(t.webFetch.fetchText).not.toHaveBeenCalled();
    expect(t.upsertIntent).toHaveBeenCalled();
  });

  it('fetches URLs through webFetch when enabled', async () => {
    const t = setup({ pull: pullRow({ body: 'See https://example.com/spec' }) });
    await t.service.getOrCompute('ws', 'pr-1');
    // Protects the enabled path so the kill-switch test above is meaningful.
    expect(t.webFetch.fetchText).toHaveBeenCalledWith('https://example.com/spec');
  });

  it('logs the token-savings line exactly once', async () => {
    const t = setup();
    await t.service.getOrCompute('ws', 'pr-1', t.log);
    const savingsCalls = t.log.info.mock.calls.filter(([, msg]) => String(msg).startsWith('intent: input ~'));
    // Protects observability (R7): one savings line per computation, carrying `saved`.
    expect(savingsCalls).toHaveLength(1);
    expect(String(savingsCalls[0]![1])).toContain('saved ~');
    expect(savingsCalls[0]![0]).toHaveProperty('savedTokens');
  });

  it('ensureForRun with a diff does not load files or run git diff', async () => {
    const t = setup();
    const intent = await t.service.ensureForRun('ws', pullRow(), repoRow, DIFF);
    // Protects "diff loaded once per run": the pre-loaded diff must be reused.
    expect(t.git.diff).not.toHaveBeenCalled();
    expect(t.getPrFiles).not.toHaveBeenCalled();
    expect(intent).toEqual(LLM_INTENT);
  });

  it('ensureForRun returns the stored intent without computing', async () => {
    const t = setup({ stored: STORED });
    const intent = await t.service.ensureForRun('ws', pullRow(), repoRow, DIFF);
    // Protects run cost: a stored intent is reused across runs.
    expect(intent).toBe(STORED);
    expect(structuredCalls(t.llm)).toHaveLength(0);
  });

  it('two concurrent getOrCompute calls share one LLM call', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    class SlowLLM extends MockLLMProvider {
      override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
        await gate;
        return super.completeStructured(req);
      }
    }
    const llm = new SlowLLM('openai', { structuredBySchema: { Intent: LLM_INTENT } });
    const t = setup({ llm });
    const a = t.service.getOrCompute('ws', 'pr-1');
    const b = t.service.getOrCompute('ws', 'pr-1');
    // let both callers reach compute() while the LLM call is still pending
    for (let i = 0; i < 20; i++) await Promise.resolve();
    release();
    const [ra, rb] = await Promise.all([a, b]);
    // Protects in-flight dedupe: double-open / StrictMode must not double-bill the LLM.
    expect(structuredCalls(llm)).toHaveLength(1);
    expect(ra).toEqual(rb);
  });
});
