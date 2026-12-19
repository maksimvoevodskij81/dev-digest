import { afterEach, describe, expect, it, vi } from 'vitest';
import { BriefService, resetBriefInFlight, type BriefDeps } from '../src/modules/brief/service.js';
import { Container } from '../src/platform/container.js';
import { loadConfig } from '../src/platform/config.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { ConfigError, ExternalServiceError, NotFoundError, ValidationError } from '../src/platform/errors.js';
import { NO_FILES_MESSAGE } from '../src/modules/brief/constants.js';
import type { Db } from '../src/db/client.js';
import type { LLMProvider, StructuredRequest } from '@devdigest/shared';

const BODY_MARKER = 'SECRET_BODY_LINE_MARKER';
const PATCH = `@@ -1,2 +1,3 @@ fn\n a\n+${BODY_MARKER}\n b\n`;
const GOOD = {
  summary: 'Adds a thing.',
  risks: [{ kind: 'logic', severity: 'medium', title: 'T', explanation: 'E', file_refs: ['src/a.ts', 'nope.ts'] }],
  review_focus: [{ file: 'src/a.ts', line: 2, reason: 'look' }],
};

interface Opts {
  sequence?: unknown[];
  body?: string | null;
  files?: { path: string; additions: number; deletions: number; patch: string | null }[];
  blastThrows?: boolean;
  count?: (s: string) => number;
  llm?: LLMProvider;
  specs?: unknown[];
  cached?: unknown;
}

function setup(o: Opts = {}) {
  const pull = { id: 'pr1', repoId: 'r1', headSha: 'head1', title: 'Title', body: o.body === undefined ? 'desc' : o.body };
  const files = o.files ?? [{ path: 'src/a.ts', additions: 2, deletions: 0, patch: PATCH }];
  const mock = new MockLLMProvider('openai', { structuredSequence: o.sequence ?? [GOOD] });
  const github = { getIssue: vi.fn(async () => ({ number: 7, title: 'Issue', body: 'x'.repeat(5000), state: 'open' })) };
  const container = new Container(loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv), {} as Db, {
    llm: { openai: o.llm ?? mock },
    // A ctx-routed llm() asks the work profile; no owners configured = personal.
    workProfile: {
      tokenClassFor: async () => 'personal',
      resolveRoute: async (configured: { provider: 'openai' | 'anthropic' | 'openrouter'; model: string }) => ({
        profile: 'personal',
        provider: configured.provider,
        model: configured.model,
        remappedFrom: null,
        reason: null,
      }),
    } as never,
    github: github as never,
    tokenizer: { count: o.count ?? ((s: string) => Math.ceil(s.length / 4)) },
  });
  let stored: unknown = o.cached;
  const reviewRepo = {
    getPull: vi.fn(async (ws: string) => (ws === 'ws' ? { ...pull } : undefined)),
    getPrFiles: vi.fn(async () => files),
    getRepo: vi.fn(async () => ({ id: 'r1', owner: 'o', name: 'r', clonePath: null })),
    getIntent: vi.fn(async () => undefined),
  };
  const briefRepo = {
    getCached: vi.fn(async () => stored),
    upsert: vi.fn(async (_id: string, json: unknown) => {
      stored = json;
    }),
  };
  const blast = {
    get: vi.fn(async () => {
      if (o.blastThrows) throw new Error('boom');
      return {
        changed_symbols: [],
        downstream: [],
        summary: '',
        stats: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
        degraded: true,
        reason: 'no_data',
        repo_id: 'r1',
        repo_full_name: 'o/r',
        commit_sha: 'x',
        max_callers_per_symbol: 5,
      };
    }),
  };
  const resolver = { resolveForAgent: vi.fn(async () => o.specs ?? []) };
  const resolveModel = vi.fn(async () => ({ provider: 'openai' as const, model: 'm1' }));
  const deps = {
    briefRepo,
    reviewRepo,
    blast,
    resolver,
    agents: async () => [{ id: 'a1', name: 'A' }],
    resolveModel,
    now: () => new Date('2026-12-08T00:00:00Z'),
  } as unknown as Partial<BriefDeps>;
  const logs: { level: string; obj: Record<string, unknown>; msg: string }[] = [];
  const log = {
    info: (obj: unknown, msg?: string) => logs.push({ level: 'info', obj: obj as Record<string, unknown>, msg: msg ?? '' }),
    warn: (obj: unknown, msg?: string) => logs.push({ level: 'warn', obj: obj as Record<string, unknown>, msg: msg ?? '' }),
  };
  const service = new BriefService(container, deps);
  return { service, mock, github, reviewRepo, briefRepo, blast, resolver, resolveModel, logs, log, pull, getStored: () => stored };
}

afterEach(() => resetBriefInFlight());

describe('BriefService.generate', () => {
  it('makes ONE call with the policy and logs one attempt + one summary (AC-27, AC-28)', async () => {
    const t = setup();
    const res = await t.service.generate('ws', 'pr1', t.log);
    const calls = t.mock.calls.filter((c) => c.method === 'completeStructured');
    expect(calls).toHaveLength(1);
    const req = calls[0]!.req as StructuredRequest<unknown>;
    expect(req.policy?.transportRetries).toBe(0);
    expect(req.policy?.deadlineMs).toBe(60000);
    expect(t.mock.requests).toHaveLength(1);
    expect(res.brief?.summary).toBe('Adds a thing.');
    expect(res.stale).toBe(false);
    expect(res.meta?.head_sha).toBe('head1');
    expect(res.brief?.risks.risks[0]!.file_refs).toEqual(['src/a.ts']);
    expect(t.briefRepo.upsert).toHaveBeenCalledTimes(1);
    expect(t.logs.filter((l) => l.msg === 'brief: attempt 1/3 valid')).toHaveLength(1);
    const summary = t.logs.filter((l) => l.msg === 'brief: generated');
    expect(summary).toHaveLength(1);
    expect(summary[0]!.obj).toMatchObject({
      prId: 'pr1', headSha: 'head1', provider: 'openai', model: 'm1', calls: 1, attempts: 1,
      budgetTokens: 8000, tokensIn: 100, tokensOut: 50, ok: true,
    });
    expect(Object.keys(summary[0]!.obj)).toEqual(
      expect.arrayContaining(['inputTokens', 'maxRequestTokens', 'costUsd', 'truncated', 'missing', 'dropped']),
    );
  });

  it('repair: invalid then valid = 2 requests, both within 8000 (AC-27a, AC-32)', async () => {
    const t = setup({ sequence: [{ nope: 1 }, GOOD] });
    const res = await t.service.generate('ws', 'pr1', t.log);
    expect(t.mock.requests).toHaveLength(2);
    expect(t.logs.map((l) => l.msg)).toEqual(
      expect.arrayContaining(['brief: attempt 1/3 invalid', 'brief: attempt 2/3 valid']),
    );
    const sum = t.logs.find((l) => l.msg === 'brief: generated')!;
    expect(sum.obj.attempts).toBe(2);
    expect(sum.obj.maxRequestTokens as number).toBeLessThanOrEqual(8000);
    expect(sum.obj.inputTokens as number).toBeLessThanOrEqual(5700);
    expect(res.meta?.attempts).toBe(2);
  });

  it('3 invalid = 502, cache kept, summary shows 3 attempts (AC-39)', async () => {
    const old = { keep: 'me' };
    const t = setup({ sequence: [{ a: 1 }, { a: 2 }, { a: 3 }], cached: old });
    await expect(t.service.generate('ws', 'pr1', t.log)).rejects.toBeInstanceOf(ExternalServiceError);
    expect(t.briefRepo.upsert).not.toHaveBeenCalled();
    expect(t.getStored()).toBe(old);
    const lines = t.logs.filter((l) => l.msg.startsWith('brief: attempt'));
    expect(lines.map((l) => l.msg)).toEqual([
      'brief: attempt 1/3 invalid', 'brief: attempt 2/3 invalid', 'brief: attempt 3/3 invalid',
    ]);
    const sum = t.logs.find((l) => l.msg === 'brief: failed')!;
    expect(sum.obj).toMatchObject({ attempts: 3, tokensIn: 300, tokensOut: 150, ok: false });
  });

  it('provider error: attempt error line, ok false, cache kept (AC-44)', async () => {
    const llm = {
      id: 'openai',
      completeStructured: async (req: StructuredRequest<unknown>) => {
        req.policy?.beforeRequest?.(req.messages, 1);
        req.policy?.onAttempt?.({ attempt: 1, outcome: 'error', tokensIn: 0, tokensOut: 0, error: 'rate limited' });
        throw new Error('rate limited');
      },
    } as unknown as LLMProvider;
    const t = setup({ llm });
    await expect(t.service.generate('ws', 'pr1', t.log)).rejects.toThrow(/Brief generation failed: rate limited/);
    expect(t.logs.some((l) => l.msg === 'brief: attempt 1/3 error')).toBe(true);
    const sum = t.logs.find((l) => l.msg === 'brief: failed')!;
    expect(sum.obj).toMatchObject({ ok: false, attempts: 1 });
    expect(t.briefRepo.upsert).not.toHaveBeenCalled();
  });

  it('irreducible facts -> ValidationError, 0 requests (AC-32)', async () => {
    const t = setup({ count: () => 99999 });
    await expect(t.service.generate('ws', 'pr1', t.log)).rejects.toBeInstanceOf(ValidationError);
    expect(t.mock.calls).toHaveLength(0);
  });

  it('a request over 8000 is refused by the guard (repair too big)', async () => {
    // Tokenizer is cheap for the first prompt, huge for the repair text.
    const count = (s: string) => (s.includes('did not match') || s.includes('{"nope"') ? 7000 : Math.ceil(s.length / 4));
    const t = setup({ sequence: [{ nope: 1 }, GOOD], count });
    await expect(t.service.generate('ws', 'pr1', t.log)).rejects.toThrow(/invalid brief after 1 attempts/);
    expect(t.mock.requests).toHaveLength(1);
    expect(t.briefRepo.upsert).not.toHaveBeenCalled();
  });

  it('no hunk body lines reach the prompt (AC-31)', async () => {
    const t = setup();
    await t.service.generate('ws', 'pr1', t.log);
    expect(JSON.stringify(t.mock.requests)).not.toContain(BODY_MARKER);
    expect(JSON.stringify(t.mock.requests)).toContain('@@ -1,2 +1,3 @@');
  });

  it('uses the injected model resolver and logs it (AC-29)', async () => {
    const t = setup();
    await t.service.generate('ws', 'pr1', t.log);
    expect(t.resolveModel).toHaveBeenCalledWith('ws');
    expect(t.logs.find((l) => l.msg === 'brief: generated')!.obj).toMatchObject({ provider: 'openai', model: 'm1' });
  });

  it('missing sources and blast_reason are set (AC-35..AC-37)', async () => {
    const t = setup({ body: null });
    const res = await t.service.generate('ws', 'pr1', t.log);
    expect(res.meta?.missing).toEqual(['intent', 'blast', 'specs', 'linked_issue', 'description']);
    expect(res.meta?.blast_reason).toBe('no_data');
    const t2 = setup({ blastThrows: true });
    const r2 = await t2.service.generate('ws', 'pr1', t2.log);
    expect(r2.meta?.missing).toContain('blast');
    expect(r2.meta?.blast_reason).toBeNull();
  });

  it('linked issue is fetched by position and its body capped (AC-38)', async () => {
    const t = setup({ body: 'Fixes #7' });
    const res = await t.service.generate('ws', 'pr1', t.log);
    expect(t.github.getIssue).toHaveBeenCalledWith({ owner: 'o', name: 'r' }, 7);
    expect(res.meta?.missing).not.toContain('linked_issue');
    const prompt = JSON.stringify(t.mock.requests[0]);
    expect(prompt).not.toContain('x'.repeat(2001));
  });

  it('specs reach specs_used; an over-budget drop is marked (AC-34, AC-34a)', async () => {
    const doc = (path: string, text: string, tokens: number) => ({
      path, type: 'spec', origin: { kind: 'agent', id: 'a1', name: 'A' }, status: 'attached', reason: null, tokens, text,
    });
    const t = setup({ specs: [doc('docs/a.md', 'hello', 2)] });
    const res = await t.service.generate('ws', 'pr1', t.log);
    expect(res.meta?.specs_used).toHaveLength(1);
    expect(res.meta?.specs_used[0]).not.toHaveProperty('text');
    expect(res.meta?.missing).not.toContain('specs');

    const big = 'word '.repeat(30000);
    const t2 = setup({ specs: [doc('docs/big.md', big, 30000)] });
    const r2 = await t2.service.generate('ws', 'pr1', t2.log);
    expect(r2.meta?.specs_used[0]).toMatchObject({ status: 'skipped', reason: 'over_budget', tokens: 0 });
    expect(r2.meta?.truncated).toContain('specs');
  });

  it('ConfigError names Settings with 0 calls (AC-45)', async () => {
    const llm = { id: 'openai' } as unknown as LLMProvider;
    const t = setup({ llm });
    const c = (t.service as unknown as { container: Container }).container;
    vi.spyOn(c, 'llm').mockRejectedValue(new ConfigError('OPENAI_API_KEY is not configured'));
    await expect(t.service.generate('ws', 'pr1', t.log)).rejects.toThrow(/Add it in Settings/);
    expect(t.mock.calls).toHaveLength(0);
  });

  it('no files -> AC-47 text, 0 calls', async () => {
    const t = setup({ files: [] });
    await expect(t.service.generate('ws', 'pr1', t.log)).rejects.toThrow(NO_FILES_MESSAGE);
    expect(t.mock.calls).toHaveLength(0);
  });

  it('head changes during the call: meta old, current new, stale (AC-25)', async () => {
    const t = setup();
    let head = 'head1';
    t.reviewRepo.getPull.mockImplementation(async (ws: string) =>
      ws === 'ws' ? ({ ...t.pull, headSha: head } as never) : (undefined as never),
    );
    const inner = t.mock.completeStructured.bind(t.mock);
    t.mock.completeStructured = (async (req: StructuredRequest<unknown>) => {
      head = 'head2';
      return inner(req as never);
    }) as never;
    const res = await t.service.generate('ws', 'pr1', t.log);
    expect(res.meta?.head_sha).toBe('head1');
    expect(res.current_head_sha).toBe('head2');
    expect(res.stale).toBe(true);
  });

  it('head changes between the pull read and the files read: files re-read, new head used', async () => {
    const t = setup();
    let n = 0;
    t.reviewRepo.getPull.mockImplementation(async () => ({ ...t.pull, headSha: n++ === 0 ? 'head1' : 'head2' }) as never);
    const res = await t.service.generate('ws', 'pr1', t.log);
    expect(t.reviewRepo.getPrFiles).toHaveBeenCalledTimes(2);
    expect(res.meta?.head_sha).toBe('head2');
  });

  it('concurrent generate calls share one model call; map is set before the 2nd await (AC-46)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const t = setup();
    const inner = t.mock.completeStructured.bind(t.mock);
    t.mock.completeStructured = (async (req: StructuredRequest<unknown>) => {
      await gate;
      return inner(req as never);
    }) as never;
    const p1 = t.service.generate('ws', 'pr1', t.log);
    const p2 = t.service.generate('ws', 'pr1', t.log);
    await new Promise((r) => setTimeout(r, 10));
    release();
    const [a, b] = await Promise.all([p1, p2]);
    expect(t.mock.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(a).toBe(b);
  });

  it('cross-workspace: NotFound and no in-flight join (AC-26)', async () => {
    const t = setup();
    const p1 = t.service.generate('ws', 'pr1', t.log);
    await expect(t.service.generate('other', 'pr1', t.log)).rejects.toBeInstanceOf(NotFoundError);
    await p1;
    expect(t.mock.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
  });
});

describe('BriefService.get', () => {
  it('brief: null with no LLM, GitHub or blast call (AC-20, AC-21)', async () => {
    const t = setup();
    const res = await t.service.get('ws', 'pr1', t.log);
    expect(res).toMatchObject({ brief: null, meta: null, current_head_sha: 'head1', stale: false });
    expect(t.mock.calls).toHaveLength(0);
    expect(t.github.getIssue).not.toHaveBeenCalled();
    expect(t.blast.get).not.toHaveBeenCalled();
  });

  it('stale after the head changes (AC-25)', async () => {
    const t = setup();
    await t.service.generate('ws', 'pr1', t.log);
    t.reviewRepo.getPull.mockImplementation(async () => ({ ...t.pull, headSha: 'head9' }) as never);
    const callsBefore = t.mock.calls.length;
    const res = await t.service.get('ws', 'pr1', t.log);
    expect(res.stale).toBe(true);
    expect(res.brief).not.toBeNull();
    expect(t.mock.calls.length).toBe(callsBefore);
  });

  it('invalid cached json -> null + warn; unknown PR -> NotFound', async () => {
    const t = setup({ cached: { old: true } });
    const res = await t.service.get('ws', 'pr1', t.log);
    expect(res.brief).toBeNull();
    expect(t.logs.some((l) => l.level === 'warn')).toBe(true);
    await expect(t.service.get('other', 'pr1', t.log)).rejects.toBeInstanceOf(NotFoundError);
  });
});
