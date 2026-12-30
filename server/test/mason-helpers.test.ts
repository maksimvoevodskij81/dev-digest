import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { MasonInboxListItem, MasonTicket } from '@devdigest/shared/contracts/mason.js';
import {
  TtlCache,
  isValidItemId,
  isValidKey,
  mergeInbox,
  zodIssueExcerpt,
} from '../src/modules/mason/helpers.js';

describe('TtlCache', () => {
  // fake clock injected into the cache, no real time is read
  let t = 0;
  const now = () => t;
  beforeEach(() => {
    t = 1_000_000;
  });

  it('serves a fresh value within 10 s and reloads after', async () => {
    const cache = new TtlCache<string>(10_000, now);
    const loader = vi.fn().mockResolvedValue('v');
    await cache.get('a', loader);
    t += 9_900;
    await cache.get('a', loader);
    // a second read inside the TTL does not call the loader
    expect(loader).toHaveBeenCalledTimes(1);
    t += 200; // 10.1 s since the load
    await cache.get('a', loader);
    // after the TTL the loader runs again
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight load between concurrent callers', async () => {
    const cache = new TtlCache<string>(10_000, now);
    let resolve!: (v: string) => void;
    const loader = vi.fn(() => new Promise<string>((r) => (resolve = r)));
    const p1 = cache.get('a', loader);
    const p2 = cache.get('a', loader);
    resolve('v');
    // both callers get the same value
    expect(await Promise.all([p1, p2])).toEqual(['v', 'v']);
    // only one loader call was made
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('does not cache a rejected load', async () => {
    const cache = new TtlCache<string>(10_000, now);
    const loader = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce('ok');
    // the first call fails
    await expect(cache.get('a', loader)).rejects.toThrow('boom');
    // the next call loads again and succeeds
    expect(await cache.get('a', loader)).toBe('ok');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('keeps keys apart and clears by prefix', async () => {
    const cache = new TtlCache<string>(10_000, now);
    const loader = vi.fn(async () => 'v');
    await cache.get('explain:ABC-1:x', loader);
    await cache.get('board:x', loader);
    cache.clear('explain:');
    await cache.get('explain:ABC-1:x', loader);
    await cache.get('board:x', loader);
    // only the cleared prefix is loaded again (2 first loads + 1 explain reload)
    expect(loader).toHaveBeenCalledTimes(3);
    cache.clear();
    await cache.get('board:x', loader);
    // clear() without a prefix drops everything
    expect(loader).toHaveBeenCalledTimes(4);
  });
});

function ticket(
  key: string,
  open: Array<{ id: string; files: string[]; choices: string[]; depth: 'deep' | 'short' }>,
): MasonTicket {
  return {
    schema: 'explain.v1',
    key,
    kind: 'feature',
    stage: 'build',
    stages: [],
    park: null,
    children: [],
    open: open.map((o) => ({
      ...o,
      kind: 'question',
      child: null,
      title: 't',
      createdAt: '2026-01-01T00:00:00Z',
    })),
    decidedNotHandled: [],
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    traps: [],
    next: null,
  };
}

describe('mergeInbox', () => {
  const list: MasonInboxListItem[] = [
    { id: 'A-1', ticket: 'ABC-1', kind: 'question', title: 'old', createdAt: '2026-01-01T10:00:00Z' },
    { id: 'B-1', ticket: 'DEF-2', kind: 'question', title: 'new', createdAt: '2026-01-02T10:00:00Z' },
    { id: 'B-0', ticket: 'DEF-2', kind: 'question', title: 'same time', createdAt: '2026-01-02T10:00:00Z' },
    { id: 'Z-9', ticket: 'GHI-3', kind: 'question', title: 'no explain', createdAt: '2026-01-01T09:00:00Z' },
  ];
  const tickets = new Map([
    ['ABC-1', ticket('ABC-1', [{ id: 'A-1', files: ['a.ts'], choices: ['yes', 'no'], depth: 'deep' }])],
    ['DEF-2', ticket('DEF-2', [{ id: 'B-1', files: [], choices: ['ok'], depth: 'short' }])],
  ]);

  it('sorts newest first, ties by id, and fills details from explain', () => {
    const out = mergeInbox(list, tickets);
    // newest first; equal times are ordered by id
    expect(out.map((i) => i.id)).toEqual(['B-0', 'B-1', 'A-1', 'Z-9']);
    // files, choices and depth come from the matching open item of explain
    expect(out.find((i) => i.id === 'A-1')).toMatchObject({
      files: ['a.ts'],
      choices: ['yes', 'no'],
      depth: 'deep',
    });
  });

  it('leaves out a PR that waits for the review of a colleague', () => {
    const open = (state: string) => new Map([['ABC-1', ticket('ABC-1', [{ id: 'A-1', files: [], choices: [], depth: 'short', decision: { approval: { state, by: [] } } } as never])]]);
    // nothing to do for the owner until the colleague answers
    expect(mergeInbox(list.slice(0, 1), open('waiting'))).toEqual([]);
    expect(mergeInbox(list.slice(0, 1), open('needed'))).toHaveLength(1);
  });

  it('keeps a PR in review when a colleague wrote something that may need work', () => {
    const wrote = (verdict: string) => new Map([['ABC-1', ticket('ABC-1', [{ id: 'A-1', files: [], choices: [], depth: 'short', decision: { approval: { state: 'waiting', by: [] }, comments: [{ verdict }] } } as never])]]);
    expect(mergeInbox(list.slice(0, 1), wrote('unclear'))).toHaveLength(1);
    expect(mergeInbox(list.slice(0, 1), wrote('false_positive'))).toEqual([]);
  });

  it('defaults an item that explain does not know', () => {
    const out = mergeInbox(list, tickets);
    // an item whose ticket is missing from explain gets safe defaults
    expect(out.find((i) => i.id === 'Z-9')).toMatchObject({ files: [], choices: [], depth: 'short' });
    // an item whose id is not in the ticket's open list gets safe defaults too
    expect(out.find((i) => i.id === 'B-0')).toMatchObject({ files: [], choices: [], depth: 'short' });
  });
});

describe('zodIssueExcerpt', () => {
  it('names paths and messages but never the input value', () => {
    const fakeToken = 'ghp_' + 'a'.repeat(30);
    const r = z
      .object({ tickets: z.array(z.object({ key: z.string(), note: z.number() })) })
      .safeParse({ tickets: [{ key: 'ok', note: fakeToken }] });
    if (r.success) throw new Error('expected failure');
    const text = zodIssueExcerpt(r.error);
    // the path of the bad field is shown
    expect(text).toContain('tickets.0.note');
    // the offending input value is not shown
    expect(text).not.toContain(fakeToken);
  });

  it('cuts to 300 chars', () => {
    const shape = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`field${i}`, z.string()]));
    const r = z.object(shape).safeParse({});
    if (r.success) throw new Error('expected failure');
    // a long issue list is cut to the excerpt limit
    expect(zodIssueExcerpt(r.error).length).toBeLessThanOrEqual(300);
  });
});

describe('key and item id validation', () => {
  it.each([
    ['ABC-123', true],
    ['abc-1', false],
    ['ABC-1; reboot', false],
    ['ABC-1\n', false],
    ['../x', false],
    ['', false],
  ])('isValidKey(%j) = %s', (v, ok) => {
    // only UPPERCASE-digits keys are accepted, anything with extra characters is refused
    expect(isValidKey(v)).toBe(ok);
  });

  it.each([
    ['ABC-1-12', true],
    ['a'.repeat(40), true],
    ['a'.repeat(41), false],
    ['a b', false],
    ['', false],
  ])('isValidItemId(%j) = %s', (v, ok) => {
    // item ids are letters, digits and dashes, 1 to 40 chars
    expect(isValidItemId(v)).toBe(ok);
  });
});
