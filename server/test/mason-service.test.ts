import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MasonCli, MasonReadCommand } from '@devdigest/shared/contracts/mason.js';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockMasonCli } from '../src/adapters/mocks.js';
import { MasonService } from '../src/modules/mason/service.js';
import { MasonCliError } from '../src/platform/mason-errors.js';
import { AppError, NotFoundError } from '../src/platform/errors.js';
import { epicBoard } from './helpers/epic-board.js';
import type { Container } from '../src/platform/container.js';

const FAKE_TOKEN = `ghp_${'a'.repeat(30)}`;
const XSS = '<img src=x onerror=alert(1)>';
const tokens = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };

const board = {
  tickets: [
    { key: 'ABC-1', kind: 'feature', stage: 'build', park: null, openItems: 2, tokens, costUsd: 0.5 },
    { key: 'ABC-2', kind: 'bug', stage: 'plan', park: 'waiting', openItems: 0, tokens, costUsd: 0 },
  ],
  skipped: [{ key: 'OLD-1', reason: 'old-flow' }],
};

const openItem = (id: string, createdAt: string, over: object = {}) => ({
  id, kind: 'question', child: null, title: `t ${id}`, createdAt,
  files: ['src/a.ts'], choices: ['yes', 'no'], depth: 'deep', ...over,
});

const ticket = (key: string, over: object = {}) => ({
  schema: 'explain.v1', key, kind: 'feature', stage: 'build', stages: ['plan', 'build'],
  park: null, children: [], open: [], decidedNotHandled: [], tokens, traps: [], next: null, ...over,
});

/** Only `config` and `masonCli` are read by the service; no DB. */
function setup(cli: MockMasonCli, masonCliPath: string | null = '/x/flow-engine') {
  let t = 1_000_000;
  const container = { config: { masonCliPath }, masonCli: cli, db: {} } as unknown as Container;
  const service = new MasonService(container, { now: () => t });
  return { service, advance: (ms: number) => { t += ms; } };
}

const codeOf = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return (e as AppError).code; }
  return undefined;
};

describe('MasonService board', () => {
  it('returns the board unchanged', async () => {
    const { service } = setup(new MockMasonCli({ status: board }));
    // two tickets and one skipped entry come back as they were
    expect(await service.getBoard()).toEqual(board);
  });

  it('rejects a wrong shape with MASON_BAD_OUTPUT and no partial data', async () => {
    const { service } = setup(new MockMasonCli({ status: {} }));
    // an empty object is not a board
    expect(await codeOf(service.getBoard())).toBe('MASON_BAD_OUTPUT');
  });

  it('passes adapter errors through with their codes', async () => {
    for (const code of ['MASON_TIMEOUT', 'MASON_BUSY'] as const) {
      const { service } = setup(new MockMasonCli({ status: new MasonCliError(code, 'x') }));
      // the same code reaches the route layer
      expect(await codeOf(service.getBoard())).toBe(code);
    }
  });

  it('caches for 10 s, reloads after 11 s (one call per window)', async () => {
    const cli = new MockMasonCli({ status: board });
    const { service, advance } = setup(cli);
    await service.getBoard();
    advance(5_000);
    await service.getBoard();
    // second call inside the TTL is served from the cache
    expect(cli.calls).toHaveLength(1);
    advance(6_000);
    await service.getBoard();
    // after 11 s the CLI is read again
    expect(cli.calls).toHaveLength(2);
  });

  it('redacts secrets and e-mails in strings but keeps key/id/schema and plain markup', async () => {
    const dirty = {
      tickets: [{ ...board.tickets[0]!, park: `see ${FAKE_TOKEN} or a@b.example` }],
      skipped: [{ key: 'OLD-1', reason: `x ${FAKE_TOKEN}` }],
    };
    const { service } = setup(new MockMasonCli({ status: dirty }));
    const out = JSON.stringify(await service.getBoard());
    // the fake token and the e-mail are gone
    expect(out).not.toContain(FAKE_TOKEN);
    expect(out).not.toContain('a@b.example');
    // the key is untouched
    expect(out).toContain('"key":"ABC-1"');
  });
});

describe('MasonService ticket', () => {
  it('rejects explain.v2 with MASON_UNSUPPORTED_SCHEMA', async () => {
    const { service } = setup(new MockMasonCli({ explain: { 'ABC-1': ticket('ABC-1', { schema: 'explain.v2' }) } }));
    // an unknown schema version is refused
    expect(await codeOf(service.getTicket('ABC-1'))).toBe('MASON_UNSUPPORTED_SCHEMA');
  });

  it('rejects a broken explain object with MASON_BAD_OUTPUT', async () => {
    const { service } = setup(new MockMasonCli({ explain: { 'ABC-1': { schema: 'explain.v1' } } }));
    // right schema literal, missing fields
    expect(await codeOf(service.getTicket('ABC-1'))).toBe('MASON_BAD_OUTPUT');
  });

  it('passes a 404 through', async () => {
    const { service } = setup(new MockMasonCli({ explain: { 'ABC-9': new NotFoundError('Ticket not found') } }));
    // unknown ticket stays not_found
    expect(await codeOf(service.getTicket('ABC-9'))).toBe('not_found');
  });

  it('rejects an invalid key before any CLI read', async () => {
    const cli = new MockMasonCli({});
    const { service } = setup(cli);
    // bad key is a 422 and the CLI is not called
    expect(await codeOf(service.getTicket('abc; rm'))).toBe('validation_error');
    expect(cli.calls).toHaveLength(0);
  });

  it('does not share one cache entry between two keys', async () => {
    const cli = new MockMasonCli({ explain: { 'ABC-1': ticket('ABC-1', { stage: 'a' }), 'ABC-2': ticket('ABC-2', { stage: 'b' }) } });
    const { service } = setup(cli);
    const a = await service.getTicket('ABC-1');
    const b = await service.getTicket('ABC-2');
    // two different reads with two different results
    expect(cli.calls).toHaveLength(2);
    expect([a.stage, b.stage]).toEqual(['a', 'b']);
  });

  it('redacts secrets in title and trap say, keeps plain markup, key and schema', async () => {
    const dirty = ticket('ABC-1', {
      children: [{ id: 'c1', repo: 'r', title: XSS, status: 'open', pr: null, dependsOn: [] }],
      traps: [{ code: 'T', say: `token ${FAKE_TOKEN} mail a@b.example` }],
    });
    const { service } = setup(new MockMasonCli({ explain: { 'ABC-1': dirty } }));
    const out = await service.getTicket('ABC-1');
    // the markup title stays byte-identical (plain data)
    expect(out.children[0]!.title).toBe(XSS);
    // secrets are masked
    expect(out.traps[0]!.say).not.toContain(FAKE_TOKEN);
    expect(out.traps[0]!.say).not.toContain('a@b.example');
    // identifiers are unchanged
    expect(out.key).toBe('ABC-1');
    expect(out.schema).toBe('explain.v1');
    expect(out.children[0]!.id).toBe('c1');
  });
});

describe('MasonService test evidence', () => {
  it('keeps the screenshot name and the changing requests of the last test', async () => {
    const test = {
      available: true,
      last: {
        at: '2026-12-30T10:00:00Z', sha: 'a'.repeat(40), verdict: 'fail', costUsd: 0.1, cannotTest: [],
        cases: [{ title: 'A link is saved', control: true, verdict: 'pass', screenshot: 'case-1.png', steps: [] }],
        writes: [{ request: 'DELETE /tags/1', body: '{}', allowed: false, why: 'Not in the test company.' }],
      },
    };
    const child = { id: 'c1', repo: 'acme/demo-api', title: 't', status: 'merged', pr: 4, dependsOn: [], test };
    const { service } = setup(new MockMasonCli({ explain: { 'ABC-1': ticket('ABC-1', { children: [child] }) } }));
    // neither field is dropped by the contract
    expect((await service.getTicket('ABC-1')).children[0]!.test).toEqual(test);
  });
});

describe('MasonService inbox', () => {
  const list = {
    items: [
      { id: 'ABC-1-1', ticket: 'ABC-1', kind: 'question', title: XSS, createdAt: '2026-12-01T10:00:00Z' },
      { id: 'ABC-1-2', ticket: 'ABC-1', kind: 'question', title: 'two', createdAt: '2026-12-03T10:00:00Z' },
      { id: 'ABC-2-1', ticket: 'ABC-2', kind: 'review', title: 'three', createdAt: '2026-12-02T10:00:00Z' },
    ],
  };
  const explainMap = () => ({
    'ABC-1': ticket('ABC-1', { open: [openItem('ABC-1-1', '2026-12-01T10:00:00Z'), openItem('ABC-1-2', '2026-12-03T10:00:00Z', { depth: 'short' })] }),
    'ABC-2': ticket('ABC-2', { open: [openItem('ABC-2-1', '2026-12-02T10:00:00Z', { files: ['b.ts'] })] }),
  });

  it('reads explain once per ticket with open items, newest first, fields filled', async () => {
    const cli = new MockMasonCli({ inbox: list, explain: explainMap() });
    const { service } = setup(cli);
    const out = await service.getInbox();
    // inbox + 2 explain reads
    expect(cli.calls.filter((c) => c.cmd === 'explain')).toHaveLength(2);
    // newest first
    expect(out.items.map((i) => i.id)).toEqual(['ABC-1-2', 'ABC-2-1', 'ABC-1-1']);
    // files / choices / depth come from explain
    expect(out.items[1]).toMatchObject({ files: ['b.ts'], choices: ['yes', 'no'], depth: 'deep' });
    // plain markup title unchanged
    expect(out.items[2]!.title).toBe(XSS);
  });

  it.each([
    ['not_found', new NotFoundError('Ticket not found')],
    ['MASON_CLI_ERROR', new MasonCliError('MASON_CLI_ERROR', 'x')],
    ['MASON_BAD_OUTPUT', new MasonCliError('MASON_BAD_OUTPUT', 'x')],
  ])('keeps items with defaults when explain fails with %s', async (_n, err) => {
    const ex = explainMap();
    const cli = new MockMasonCli({ inbox: list, explain: { ...ex, 'ABC-2': err } });
    const { service } = setup(cli);
    const out = await service.getInbox();
    // all three items still listed
    expect(out.items).toHaveLength(3);
    // the failed ticket's item has the defaults
    expect(out.items.find((i) => i.id === 'ABC-2-1')).toMatchObject({ files: [], choices: [], depth: 'short' });
  });

  it('drops an item whose ticket is not a valid key', async () => {
    const bad = { items: [...list.items, { id: 'X-1', ticket: 'abc; rm', kind: 'question', title: 'bad', createdAt: '2026-12-04T10:00:00Z' }] };
    const cli = new MockMasonCli({ inbox: bad, explain: explainMap() });
    const out = await setup(cli).service.getInbox();
    // the bad item is gone
    expect(out.items.map((i) => i.id)).not.toContain('X-1');
    // and no explain was tried for it
    expect(cli.calls.filter((c) => c.cmd === 'explain')).toHaveLength(2);
  });

  describe('fan-out deadline', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const mk = (cli: MasonCli) =>
      new MasonService({ config: { masonCliPath: '/x' }, masonCli: cli, db: {} } as unknown as Container, {
        fanoutDeadlineMs: 1000,
      });

    it('returns defaults for tickets not explained in time and starts no more reads', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T00:00:00Z'));
      const started: string[] = [];
      const cli: MasonCli = {
        read(cmd: MasonReadCommand) {
          if (cmd.cmd === 'inbox') return Promise.resolve(list);
          if (cmd.cmd === 'explain') started.push(cmd.key);
          return new Promise<unknown>(() => undefined);
        },
      };
      const p = mk(cli).getInbox();
      await vi.advanceTimersByTimeAsync(1000);
      const out = await p;
      // all items are still listed, with default extras
      expect(out.items).toHaveLength(3);
      expect(out.items.every((i) => i.files.length === 0 && i.depth === 'short')).toBe(true);
      await vi.advanceTimersByTimeAsync(5000);
      // both tickets were started once, nothing new after the deadline
      expect([...started].sort()).toEqual(['ABC-1', 'ABC-2']);
    });

    it('does not start queued explains once the deadline passed', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T00:00:00Z'));
      const many = {
        items: ['ABC-1', 'ABC-2', 'ABC-3', 'ABC-4'].map((t, n) => ({
          id: `${t}-1`, ticket: t, kind: 'question', title: 't', createdAt: `2026-12-0${n + 1}T10:00:00Z`,
        })),
      };
      const started: string[] = [];
      const resolvers: Array<(v: unknown) => void> = [];
      const cli: MasonCli = {
        read(cmd: MasonReadCommand) {
          if (cmd.cmd === 'inbox') return Promise.resolve(many);
          if (cmd.cmd === 'explain') started.push(cmd.key);
          return new Promise<unknown>((r) => resolvers.push(r));
        },
      };
      const p = mk(cli).getInbox();
      await vi.advanceTimersByTimeAsync(1000);
      await p;
      // the two hung reads finish late: the two still waiting must not start now
      resolvers.forEach((r) => r(ticket('ABC-1')));
      await vi.advanceTimersByTimeAsync(10);
      expect(started).toHaveLength(2);
    });

    it('stops the other worker when one explain fails with an infrastructure error', async () => {
      const many = {
        items: ['ABC-1', 'ABC-2', 'ABC-3', 'ABC-4', 'ABC-5'].map((t, n) => ({
          id: `${t}-1`, ticket: t, kind: 'question', title: 't', createdAt: `2026-12-0${n + 1}T10:00:00Z`,
        })),
      };
      const started: string[] = [];
      let releaseSlow: (v: unknown) => void = () => undefined;
      const cli: MasonCli = {
        read(cmd: MasonReadCommand) {
          if (cmd.cmd === 'inbox') return Promise.resolve(many);
          if (cmd.cmd !== 'explain') return Promise.reject(new Error('unexpected'));
          started.push(cmd.key);
          // the first explain hangs a little, the second fails at once with a busy CLI
          if (started.length === 1) return new Promise<unknown>((r) => (releaseSlow = r));
          return Promise.reject(new MasonCliError('MASON_BUSY', 'busy'));
        },
      };
      // expected: the inbox fails with the infrastructure error
      expect(await codeOf(mk(cli).getInbox())).toBe('MASON_BUSY');
      releaseSlow(ticket('ABC-1'));
      await new Promise((r) => setTimeout(r, 10));
      // expected: the hung worker finished its own read but started no new explain afterwards
      expect(started).toHaveLength(2);
    });
  });

  it.each(['MASON_NOT_INSTALLED', 'MASON_HOME_MISSING', 'MASON_TIMEOUT'] as const)(
    'fails the whole inbox on %s',
    async (code) => {
      const ex = explainMap();
      const cli = new MockMasonCli({ inbox: list, explain: { ...ex, 'ABC-2': new MasonCliError(code, 'x') } });
      const { service } = setup(cli);
      // infrastructure errors are not hidden
      expect(await codeOf(service.getInbox())).toBe(code);
    },
  );
});

describe('mason module static checks', () => {
  const dir = join(__dirname, '../src/modules/mason');
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  const src = (f: string) => readFileSync(join(dir, f), 'utf8');

  it('has no I/O, adapter or DB code outside the repository', () => {
    const forbidden = [
      /node:child_process/, /node:fs/, /adapters\//, /\bfetch\(/, /db\/schema/,
      /\bt\.[a-zA-Z]+/, /writeFile/, /appendFile/,
    ];
    for (const f of files.filter((f) => f !== 'repository.ts')) {
      for (const re of forbidden) {
        // none of the forbidden patterns appears in any module file
        expect(re.test(src(f)), `${f} matches ${re}`).toBe(false);
      }
    }
  });

  it('only actions.ts starts write commands, and the routes never touch container.masonCli', () => {
    // the port's write calls live in one file, behind the setting and the per-ticket guard
    expect(files.filter((f) => /masonCli\.(decide|startRun)\(/.test(src(f)))).toEqual(['actions.ts']);
    expect(src('routes.ts')).not.toContain('masonCli');
  });
});

describe('MasonService epic board', () => {
  const raw = () => JSON.parse(JSON.stringify(epicBoard));

  it('makes one board call in 10 s and no explain call', async () => {
    const cli = new MockMasonCli({ board: { 'ABC-100': raw() } });
    const { service, advance } = setup(cli);
    const a = await service.getEpicBoard('ABC-100');
    advance(5_000);
    await service.getEpicBoard('ABC-100');
    // six cards, one CLI call, and it is `board`
    expect(a.cards).toHaveLength(6);
    expect(cli.calls).toEqual([{ cmd: 'board', key: 'ABC-100' }]);
    advance(6_000);
    await service.getEpicBoard('ABC-100');
    expect(cli.calls).toHaveLength(2);
  });

  it('redacts secrets and e-mails in titles and comments, keeps keys', async () => {
    const dirty = raw();
    dirty.cards[0].title = `x ${FAKE_TOKEN}`;
    dirty.cards[3].comments.latest[0].text = 'mail a@b.example';
    const { service } = setup(new MockMasonCli({ board: { 'ABC-100': dirty } }));
    const out = JSON.stringify(await service.getEpicBoard('ABC-100'));
    expect(out).not.toContain(FAKE_TOKEN);
    expect(out).not.toContain('a@b.example');
    expect(out).toContain('"key":"ABC-101"');
  });

  it('rejects epic-board.v2, a broken object and a bad key', async () => {
    const cli = new MockMasonCli({ board: { 'ABC-1': { ...raw(), schema: 'epic-board.v2' }, 'ABC-2': { schema: 'epic-board.v1' } } });
    const { service } = setup(cli);
    expect(await codeOf(service.getEpicBoard('ABC-1'))).toBe('MASON_UNSUPPORTED_SCHEMA');
    expect(await codeOf(service.getEpicBoard('ABC-2'))).toBe('MASON_BAD_OUTPUT');
    expect(await codeOf(service.getEpicBoard('abc; rm'))).toBe('validation_error');
    expect(cli.calls).toHaveLength(2);
  });

  it('passes a 404 through', async () => {
    const { service } = setup(new MockMasonCli({ board: { 'ABC-9': new NotFoundError('Epic not found') } }));
    expect(await codeOf(service.getEpicBoard('ABC-9'))).toBe('not_found');
  });
});
