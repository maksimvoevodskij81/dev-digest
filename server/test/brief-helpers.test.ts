import { describe, it, expect } from 'vitest';
import type { StructuredAttempt } from '@devdigest/shared';
import type { BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';
import type { CachedBrief } from '@devdigest/shared/contracts/brief-api.js';
import type { ResolvedProjectDoc } from '@devdigest/shared/contracts/project-context.js';
import {
  assembleBrief,
  attemptLogLine,
  briefLogLine,
  buildMeta,
  parseCached,
  specsUsed,
  summarizeAttempts,
  toResponse,
} from '../src/modules/brief/helpers.js';

const dropped = { risk_file_refs: 0, risks: 0, review_focus: 0 };
const grounded = { summary: 's', risks: [], review_focus: [], dropped };

const meta = (head_sha: string) =>
  buildMeta({
    headSha: head_sha,
    generatedAt: '2026-12-08T10:00:00.000Z',
    provider: 'openai',
    model: 'm',
    attempts: 1,
    inputTokens: 100,
    missing: [],
    blastReason: null,
    blastPartial: false,
    specsUsed: [],
    truncated: [],
    dropped,
  });
const cached = (sha: string): CachedBrief => ({ brief: assembleBrief(null, null, grounded), meta: meta(sha) });

describe('parseCached / toResponse', () => {
  it('no cache gives brief null, meta null, stale false', () => {
    expect(toResponse('p1', 'abc', null)).toEqual({
      pr_id: 'p1',
      brief: null,
      meta: null,
      current_head_sha: 'abc',
      stale: false,
    });
  });

  it('same sha is fresh, different sha is stale', () => {
    const c = parseCached(JSON.parse(JSON.stringify(cached('aaa'))));
    expect(toResponse('p1', 'aaa', c).stale).toBe(false);
    const r = toResponse('p1', 'bbb', c);
    expect(r.stale).toBe(true);
    expect(r.meta?.head_sha).toBe('aaa');
    expect(r.current_head_sha).toBe('bbb');
  });

  it('an old json without summary gives null', () => {
    const old = JSON.parse(JSON.stringify(cached('aaa')));
    delete old.brief.summary;
    expect(parseCached(old)).toBeNull();
    expect(parseCached(null)).toBeNull();
    expect(parseCached({ intent: {} })).toBeNull();
  });
});

describe('assembleBrief', () => {
  it('uses placeholders and empty history when sources are missing', () => {
    const b = assembleBrief(null, null, grounded);
    expect(b.intent).toEqual({ intent: '', in_scope: [], out_of_scope: [] });
    expect(b.blast).toEqual({ changed_symbols: [], downstream: [], summary: '' });
    expect(b.history).toEqual({ history: [] });
    expect(b.risks).toEqual({ risks: [] });
  });

  it('reduces the blast response to BlastRadius fields', () => {
    const blast = {
      changed_symbols: [{ name: 'f', file: 'a.ts', kind: 'function' }],
      downstream: [],
      summary: 'sum',
      stats: { symbols: 1, callers: 0, endpoints: 0, crons: 0 },
      degraded: false,
      reason: null,
      repo_id: 'r',
      repo_full_name: 'o/r',
      commit_sha: 'x',
      max_callers_per_symbol: 5,
    } satisfies BlastRadiusResponse;
    const b = assembleBrief({ intent: 'i', in_scope: ['a'], out_of_scope: [] }, blast, grounded);
    expect(Object.keys(b.blast).sort()).toEqual(['changed_symbols', 'downstream', 'summary']);
    expect(b.intent.intent).toBe('i');
  });
});

describe('specsUsed', () => {
  const doc = (path: string, status: 'attached' | 'skipped', tokens: number): ResolvedProjectDoc => ({
    path,
    type: 'spec' as ResolvedProjectDoc['type'],
    origin: { kind: 'agent' as ResolvedProjectDoc['origin']['kind'], id: 'a', name: 'A' },
    status,
    reason: status === 'skipped' ? 'not_found' : null,
    tokens,
    text: status === 'attached' ? 'BODY' : null,
  });

  it('has no text and marks budget drops over_budget with 0 tokens', () => {
    const out = specsUsed([doc('a.md', 'attached', 50), doc('b.md', 'attached', 70), doc('c.md', 'skipped', 0)], ['b.md']);
    for (const d of out) expect('text' in d).toBe(false);
    expect(out[0]).toMatchObject({ path: 'a.md', status: 'attached', tokens: 50 });
    expect(out[1]).toMatchObject({ path: 'b.md', status: 'skipped', reason: 'over_budget', tokens: 0 });
    expect(out[2]).toMatchObject({ path: 'c.md', status: 'skipped', reason: 'not_found' });
  });
});

describe('attempt log lines', () => {
  it('numbers the message and keeps error only when set', () => {
    const l = attemptLogLine({ attempt: 2, outcome: 'invalid', tokensIn: 10, tokensOut: 5 }, 3);
    expect(l.msg).toBe('brief: attempt 2/3 invalid');
    expect(l.obj).toEqual({ attempt: 2, of: 3, outcome: 'invalid', tokensIn: 10, tokensOut: 5 });
    const e = attemptLogLine({ attempt: 1, outcome: 'error', tokensIn: 0, tokensOut: 0, error: 'boom' }, 3);
    expect(e.msg).toBe('brief: attempt 1/3 error');
    expect(e.obj.error).toBe('boom');
  });

  it('summarizeAttempts adds tokens including an error attempt', () => {
    const a: StructuredAttempt[] = [
      { attempt: 1, outcome: 'invalid', tokensIn: 100, tokensOut: 20 },
      { attempt: 2, outcome: 'error', tokensIn: 0, tokensOut: 0, error: 'x' },
      { attempt: 3, outcome: 'valid', tokensIn: 120, tokensOut: 30 },
    ];
    expect(summarizeAttempts(a)).toEqual({ attempts: 3, tokensIn: 220, tokensOut: 50, lastOutcome: 'valid' });
    expect(summarizeAttempts(a.slice(0, 2)).lastOutcome).toBe('error');
    expect(summarizeAttempts([])).toEqual({ attempts: 0, tokensIn: 0, tokensOut: 0, lastOutcome: null });
  });
});

describe('briefLogLine', () => {
  const base = {
    prId: 'p1',
    headSha: 'abc',
    provider: 'openai',
    model: 'm',
    attempts: 2,
    inputTokens: 4000,
    maxRequestTokens: 5200,
    tokensIn: 9000,
    tokensOut: 300,
    costUsd: 0.01,
    truncated: ['specs'],
    missing: ['intent' as const],
    dropped,
    ok: true,
  };

  it('has every AC-28 field and calls 1, budget 8000', () => {
    const { obj } = briefLogLine(base);
    expect(Object.keys(obj).sort()).toEqual(
      [
        'prId', 'headSha', 'provider', 'model', 'calls', 'attempts', 'inputTokens', 'maxRequestTokens',
        'budgetTokens', 'tokensIn', 'tokensOut', 'costUsd', 'truncated', 'missing', 'dropped', 'ok',
      ].sort(),
    );
    expect(obj.calls).toBe(1);
    expect(obj.budgetTokens).toBe(8000);
  });

  it('failure keeps error and null cost', () => {
    const { obj, msg } = briefLogLine({ ...base, ok: false, costUsd: null, error: 'bad' });
    expect(obj.error).toBe('bad');
    expect(obj.costUsd).toBeNull();
    expect(msg).toBe('brief: failed');
  });
});
