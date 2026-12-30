import { describe, it, expect } from 'vitest';
import {
  MasonBoard,
  MasonTicket,
  MasonInbox,
  MasonInboxList,
  MasonEpicBoard,
  MasonErrorCode,
  MasonPrDecisionBody,
  MASON_KEY_RE,
  MASON_ITEM_ID_RE,
} from '../src/vendor/shared/contracts/mason.js';
import { epicBoard } from './helpers/epic-board.js';

const tokens = { input: 10, output: 2, cacheRead: 50, cacheWrite: 8 };

const explain = () => ({
  schema: 'explain.v1',
  key: 'ABC-1',
  kind: 'feature',
  route: 'default',
  stage: 'build',
  stages: ['refine', 'plan', 'build'],
  park: null,
  children: [
    { id: 'c1', repo: 'org/a', title: 'First', status: 'merged', pr: 12, dependsOn: [] },
    { id: 'c2', repo: 'org/b', title: 'Second', status: 'todo', pr: null, dependsOn: ['c1'] },
  ],
  open: [
    {
      id: 'ABC-1-1',
      kind: 'question',
      child: null,
      title: 'Which way?',
      createdAt: '2026-12-20T10:00:00Z',
      files: ['a.md'],
      choices: ['approve', 'reject'],
      depth: 'deep',
    },
  ],
  decidedNotHandled: ['ABC-1-0'],
  tokens,
  traps: [
    { code: 'RUN_TO_APPLY', say: 'run it' },
    { code: 'LOCKED', command: 'run ABC-1', say: 'busy', fix: 'wait' },
  ],
  next: { command: 'run ABC-1', paid: true, why: 'continue' },
});

describe('mason contract', () => {
  it('parses a status board with two tickets and one skipped', () => {
    // Expect: both tickets and the skipped entry survive the parse.
    const board = MasonBoard.parse({
      tickets: [
        { key: 'ABC-1', kind: 'feature', stage: 'build', park: null, openItems: 1, tokens, costUsd: 0.5 },
        { key: 'ABC-2', kind: 'bug', stage: 'plan', park: 'waiting', openItems: 0, tokens, costUsd: 0 },
      ],
      skipped: [{ key: 'ABC-3', reason: 'old-flow' }],
    });
    expect(board.tickets).toHaveLength(2);
    expect(board.skipped).toEqual([{ key: 'ABC-3', reason: 'old-flow' }]);
  });

  it('accepts null tokens and costUsd on a board item (spec shape)', () => {
    // Expect: null is allowed for both fields.
    const r = MasonBoard.safeParse({
      tickets: [{ key: 'ABC-1', kind: 'k', stage: 's', park: null, openItems: 0, tokens: null, costUsd: null }],
      skipped: [],
    });
    expect(r.success).toBe(true);
  });

  it('parses explain.v1 with children, open items, traps and next', () => {
    // Expect: pr null and a number both work, child null works, next object works.
    const t = MasonTicket.parse(explain());
    expect(t.children.map((c) => c.pr)).toEqual([12, null]);
    expect(t.open[0]?.child).toBeNull();
    expect(t.traps[0]?.command).toBeUndefined();
    expect(t.traps[1]?.fix).toBe('wait');
    expect(t.next?.paid).toBe(true);
  });

  it('parses explain.v1 with next null and no route', () => {
    // Expect: next null and a missing optional route are fine.
    const { route: _route, ...rest } = explain();
    const t = MasonTicket.parse({ ...rest, next: null });
    expect(t.next).toBeNull();
    expect(t.route).toBeUndefined();
  });

  it('ignores unknown fields, also inside a child, an open item and a trap', () => {
    // Expect: parse succeeds and the extra keys are stripped everywhere.
    const raw = explain() as Record<string, any>;
    raw.extra = 1;
    raw.children[0].extra = 1;
    raw.open[0].extra = 1;
    raw.traps[0].extra = 1;
    const t = MasonTicket.parse(raw) as Record<string, any>;
    expect(t.extra).toBeUndefined();
    expect(t.children[0].extra).toBeUndefined();
    expect(t.open[0].extra).toBeUndefined();
    expect(t.traps[0].extra).toBeUndefined();
  });

  it('accepts a new enum value such as stage "future-stage"', () => {
    // Expect: enums are plain strings, so a new value does not break parsing.
    const r = MasonTicket.safeParse({ ...explain(), stage: 'future-stage' });
    expect(r.success).toBe(true);
  });

  it('rejects schema explain.v2', () => {
    // Expect: only the explain.v1 literal parses.
    expect(MasonTicket.safeParse({ ...explain(), schema: 'explain.v2' }).success).toBe(false);
  });

  it('parses the inbox list and the enriched inbox', () => {
    // Expect: the CLI shape has 5 fields; the DTO adds files, choices, depth.
    const item = { id: 'ABC-1-1', ticket: 'ABC-1', kind: 'question', title: 't', createdAt: '2026-12-20' };
    expect(MasonInboxList.safeParse({ items: [item] }).success).toBe(true);
    expect(
      MasonInbox.safeParse({ items: [{ ...item, files: [], choices: ['approve'], depth: 'short' }] }).success,
    ).toBe(true);
    expect(MasonInbox.safeParse({ items: [item] }).success).toBe(false);
  });

  it('lists all 10 error codes', () => {
    // Expect: the enum has the 9 codes of the spec plus MASON_REFUSED for a refused PR decision.
    expect(MasonErrorCode.options).toHaveLength(10);
  });

  it('keeps an old explain valid and reads the decision of a new one', () => {
    const open = { id: 'ABC-1-5', kind: 'pr_decision', child: 'c1', title: 't', createdAt: 'x', files: [], choices: [], depth: 'short' };
    const decision = { child: 'c1', sha: 'a'.repeat(40), number: 7, url: 'u', recommend: 'merge', why: 'w', ask: '', open: [], fixed: [], recheck: [] };
    // Expect: an item without `decision` (old engine) and one with it both pass.
    expect(MasonTicket.safeParse({ ...explain(), open: [open] }).success).toBe(true);
    expect(MasonTicket.safeParse({ ...explain(), open: [{ ...open, decision }] }).success).toBe(true);
    // Expect: the optional improvements of a newer engine reach the page.
    const suggest = [{ problem: 'p', now: 'n', after: 'a', ref: 'src/a.ts:1', request: 'r' }];
    expect(MasonTicket.parse({ ...explain(), open: [{ ...open, decision: { ...decision, suggest } }] }).open[0]!.decision!.suggest).toEqual(suggest);
    // Expect: a decision with a missing field is not accepted half way.
    expect(MasonTicket.safeParse({ ...explain(), open: [{ ...open, decision: { child: 'c1' } }] }).success).toBe(false);
  });

  it('checks the PR decision body', () => {
    const sha = 'a'.repeat(40);
    const ok = (b: object) => MasonPrDecisionBody.safeParse(b).success;
    // Expect: a good merge and a good finish pass.
    expect(ok({ action: 'merge', child: 'c1', sha, acceptRisk: false })).toBe(true);
    expect(ok({ action: 'finish', child: 'c1', sha, text: 'fix it' })).toBe(true);
    // Expect: text that begins with a dash, empty text, a long text and a short sha are all refused.
    expect(ok({ action: 'finish', child: 'c1', sha, text: '-x' })).toBe(false);
    expect(ok({ action: 'recheck', child: 'c1', sha, text: ' ' })).toBe(false);
    expect(ok({ action: 'recheck', child: 'c1', sha, text: 'a'.repeat(501) })).toBe(false);
    expect(ok({ action: 'merge', child: 'c1', sha: 'abc', acceptRisk: false })).toBe(false);
  });

  it('reads the test of a child, with new values and fields, and leaves it out for an old engine', () => {
    const step = { request: 'PUT /tag-links', expected: '200', status: 200, ms: 12, answer: '{}', ok: true, extra: 1 };
    const test = {
      available: true,
      last: {
        at: '2026-12-30T10:00:00Z', sha: 'a'.repeat(40), verdict: 'later', costUsd: 0.2,
        cases: [{ title: 'A link is saved', control: true, verdict: 'skipped', steps: [step] }],
        cannotTest: [{ ac: 'AC-2', why: 'It needs a browser.' }],
      },
    };
    const [first, second] = explain().children;
    const t = MasonTicket.parse({ ...explain(), children: [{ ...first, test }, second] });
    expect(t.children[0]!.test?.last?.cases[0]?.steps[0]?.status).toBe(200);
    expect(t.children[0]!.test?.last?.cases[0]?.verdict).toBe('skipped');
    expect(t.children[1]).not.toHaveProperty('test');
  });

  it('MASON_KEY_RE accepts ABC-123 and rejects unsafe values', () => {
    // Expect: only a clean KEY passes; trailing newline and shell text fail.
    expect(MASON_KEY_RE.test('ABC-123')).toBe(true);
    for (const bad of ['abc-1', 'ABC-1; rm -rf', 'ABC-1\n', '../x']) {
      expect(MASON_KEY_RE.test(bad)).toBe(false);
    }
  });

  it('MASON_ITEM_ID_RE accepts ABC-1-12 and rejects 41 chars and spaces', () => {
    // Expect: 40 chars max, letters digits and dash only.
    expect(MASON_ITEM_ID_RE.test('ABC-1-12')).toBe(true);
    expect(MASON_ITEM_ID_RE.test('a'.repeat(40))).toBe(true);
    expect(MASON_ITEM_ID_RE.test('a'.repeat(41))).toBe(false);
    expect(MASON_ITEM_ID_RE.test('a b')).toBe(false);
  });
});

describe('MasonEpicBoard', () => {
  const board = () => JSON.parse(JSON.stringify(epicBoard));

  it('parses the ABC-100 example', () => {
    expect(MasonEpicBoard.parse(board()).cards).toHaveLength(6);
  });

  it('accepts an unknown field and a new column value', () => {
    const raw = board();
    raw.extra = 1;
    raw.cards[0].column = 'future_column';
    const r = MasonEpicBoard.parse(raw);
    expect(r.cards[0]?.column).toBe('future_column');
    expect((r as Record<string, unknown>).extra).toBeUndefined();
  });

  it('keeps an unknown cost as null, not 0', () => {
    const raw = board();
    raw.cards[0].costUsd = null;
    expect(MasonEpicBoard.parse(raw).cards[0]?.costUsd).toBeNull();
  });

  it('accepts a PR without a url and a parked or closed Epic with its note', () => {
    const raw = board();
    raw.cards[1].children[0].pr.url = null;
    raw.epic.parked = { at: '2026-12-27T08:00:00.000Z', text: 'waiting for legal' };
    raw.epic.closed = { at: '2026-12-27T09:00:00.000Z', text: 'done by hand' };
    const r = MasonEpicBoard.parse(raw);
    expect(r.cards[1]?.children[0]?.pr?.url).toBeNull();
    expect(r.epic.parked?.text).toBe('waiting for legal');
  });

  it('rejects epic-board.v2', () => {
    expect(MasonEpicBoard.safeParse({ ...board(), schema: 'epic-board.v2' }).success).toBe(false);
  });
});
