import { describe, expect, it, vi } from 'vitest';
import type { MasonDecision } from '@devdigest/shared/contracts/mason.js';
import { MockMasonCli } from '../src/adapters/mocks.js';
import { MasonActions } from '../src/modules/mason/actions.js';
import { MasonService } from '../src/modules/mason/service.js';
import { MasonCliError } from '../src/platform/mason-errors.js';
import { NotFoundError, type AppError } from '../src/platform/errors.js';
import type { Container } from '../src/platform/container.js';

const closes = { code: 'RUN_CLOSES_TICKET', say: 'may close' };
const item = { id: 'ABC-1-2', kind: 'ready_to_push', child: null, title: 'Push c1?', createdAt: '2026-12-26T10:00:00Z', files: [], choices: ['approve', 'reject'], depth: 'short' };
const ticket = (over: object = {}) => ({
  schema: 'explain.v1', key: 'ABC-1', kind: 'ticket', stage: 'gate', stages: ['gate'], park: null, children: [], open: [item],
  decidedNotHandled: [], tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, traps: [], next: null, ...over,
});
const ok: MasonDecision = { itemId: 'ABC-1-2', reject: false, title: 'Push c1?', confirmClose: false };

function setup(first: object = ticket(), enabled = true) {
  const explain: Record<string, unknown> = { 'ABC-1': first };
  const cli = new MockMasonCli({ explain });
  let now = 1_000_000;
  const container = { config: {}, masonCli: cli, db: {} } as unknown as Container;
  const service = new MasonService(container, { now: () => now });
  const actions = new MasonActions(container, service, { writesEnabled: async () => enabled, translateEnabled: async () => enabled }, () => now);
  const log = { info: vi.fn(), warn: vi.fn() };
  return {
    cli, service, log, explain, actions,
    decide: (d: Partial<MasonDecision> = {}) => actions.decide('ws', 'ABC-1', { ...ok, ...d }, log as never),
    setEnabled: (v: boolean) => { enabled = v; },
    advance: (ms: number) => { now += ms; },
  };
}
const codeOf = (p: Promise<unknown>) => p.then(() => 'ok', (e: AppError) => e.code);

describe('MasonActions', () => {
  it('approves, then runs, and reports the end of the run', async () => {
    const s = setup();
    const res = await s.decide();
    // the decision comes first, the run second, each once
    expect(s.cli.writes).toEqual(['approve ABC-1-2', 'run ABC-1']);
    expect(res.job).toMatchObject({ key: 'ABC-1', state: 'running' });
    s.cli.finishRun({ exitCode: 0, tail: 'ABC-1: waiting' });
    await new Promise((r) => setTimeout(r, 0));
    // the page can read the result later, also after a reload
    expect((await s.actions.runs('ws')).jobs).toMatchObject([{ state: 'finished', exitCode: 0, tail: 'ABC-1: waiting' }]);
    // one log line per command, plus one for the end of the run
    expect(s.log.info.mock.calls.map((c) => (c[0] as { action: string }).action)).toEqual(['approve', 'run', 'run']);
    s.advance(60 * 60 * 1000 + 1);
    expect((await s.actions.runs('ws')).jobs).toEqual([]);
  });

  it('goes on without DevDigest only when the item lists that choice', async () => {
    const plain = setup();
    // not offered: nothing is written
    expect(await codeOf(plain.decide({ noDevdigest: true }))).toBe('validation_error');
    expect(plain.cli.writes).toEqual([]);
    const s = setup(ticket({ open: [{ ...item, kind: 'gate_red', cause: 'devdigest_sync', choices: ['approve', 'approve-no-devdigest', 'reject'] }] }));
    // reject and go on at once is no choice
    expect(await codeOf(s.decide({ reject: true, noDevdigest: true }))).toBe('validation_error');
    expect(await codeOf(s.decide({ noDevdigest: true }))).toBe('ok');
    expect(s.cli.writes).toEqual(['approve ABC-1-2 --no-devdigest', 'run ABC-1']);
  });

  it('translates only with its switch on, and runs nothing', async () => {
    const s = setup();
    // the answer of the engine comes back as it is; no ticket command is sent
    expect(await s.actions.translate('ws', 'Mason says')).toEqual({ text: 'ru: Mason says' });
    expect(s.cli.writes).toEqual(['translate Mason says']);
    s.setEnabled(false);
    // off: refused before the paid call
    expect(await codeOf(s.actions.translate('ws', 'Mason says'))).toBe('validation_error');
    expect(s.cli.writes).toHaveLength(1);
  });

  it('does not run when the decision failed', async () => {
    const s = setup();
    s.cli.onWrite = () => { throw new MasonCliError('MASON_TIMEOUT', 'slow'); };
    // the error reaches the page, no run was tried, and the failure is logged
    expect(await codeOf(s.decide())).toBe('MASON_TIMEOUT');
    expect(s.cli.writes).toEqual(['approve ABC-1-2']);
    expect(s.log.warn).toHaveBeenCalledTimes(1);
    s.cli.onWrite = () => {};
    // the ticket is free again for a retry
    expect(await codeOf(s.decide())).toBe('ok');
  });

  it('lets one of two parallel clicks through, and none while the ticket runs', async () => {
    const s = setup();
    const codes = await Promise.all([codeOf(s.decide()), codeOf(s.decide({ reject: true }))]);
    expect(codes).toEqual(['ok', 'MASON_BUSY']);
    // the run is still going: a third click is refused too
    expect(await codeOf(s.decide())).toBe('MASON_BUSY');
    expect(s.cli.writes).toEqual(['approve ABC-1-2', 'run ABC-1']);
  });

  it.each([
    ['the switch is off', () => setup(ticket(), false), {}, 'MASON_WRITES_DISABLED'],
    ['the item is closed', () => setup(ticket({ open: [] })), {}, 'MASON_ITEM_CLOSED'],
    ['the item changed after the page was read', () => setup(), { title: 'Push c1? (old text)' }, 'MASON_ITEM_CLOSED'],
    ['Mason does not offer reject', () => setup(ticket({ open: [{ ...item, choices: ['approve', 'reject-note'] }] })), { reject: true }, 'validation_error'],
    ['Mason holds the ticket', () => setup(ticket({ traps: [{ code: 'LOCKED', say: 'x' }] })), {}, 'MASON_BUSY'],
    ['the run may close the ticket and it was not confirmed', () => setup(ticket({ traps: [closes] })), {}, 'validation_error'],
  ] as const)('writes nothing when %s', async (_name, make, d, code) => {
    const s = make();
    expect(await codeOf(s.decide(d))).toBe(code);
    // no command reached Mason
    expect(s.cli.writes).toEqual([]);
  });

  it('runs a ticket that may close only after the confirmation', async () => {
    const s = setup(ticket({ traps: [closes] }));
    await s.decide({ confirmClose: true });
    expect(s.cli.writes).toEqual(['approve ABC-1-2', 'run ABC-1']);
  });

  it('stops before the run when the decision itself makes the ticket close, or its state is unreadable', async () => {
    const s = setup();
    s.cli.onWrite = () => { s.explain['ABC-1'] = ticket({ open: [], traps: [closes] }); };
    // the decision is saved, the run waits for the owner
    expect(await s.decide()).toEqual({ job: null, notStarted: 'closes_ticket' });
    const u = setup();
    u.cli.onWrite = () => { u.explain['ABC-1'] = new Error('gone'); };
    expect(await u.decide()).toEqual({ job: null, notStarted: 'state_unknown' });
    expect([...s.cli.writes, ...u.cli.writes]).toEqual(['approve ABC-1-2', 'approve ABC-1-2']);
  });

  it('says that the decision is saved when the run cannot start', async () => {
    const s = setup();
    s.cli.onWrite = (cmd) => { if (cmd.startsWith('run')) throw new MasonCliError('MASON_NOT_INSTALLED', 'x'); };
    // not an error: the item is closed already, only the run is missing
    expect(await s.decide()).toEqual({ job: null, notStarted: 'run_error' });
    s.cli.onWrite = () => {};
    // the ticket is not blocked by the failed start
    expect(await codeOf(s.decide())).toBe('ok');
  });

  it('can stop a run after the switch was turned off', async () => {
    const s = setup();
    await s.decide();
    s.setEnabled(false);
    // Stop is the safety button, it never answers 403
    expect((await s.actions.cancel('ws', 'ABC-1')).jobs[0]).toMatchObject({ state: 'cancelled' });
  });

  it('cancels a run and frees the ticket', async () => {
    const s = setup();
    await s.decide();
    await s.actions.cancel('ws', 'ABC-1');
    await new Promise((r) => setTimeout(r, 0));
    // stopped by the owner is not the same as failed
    expect((await s.actions.runs('ws')).jobs[0]).toMatchObject({ state: 'cancelled', exitCode: null });
    expect(await codeOf(s.decide())).toBe('ok');
  });

  it('a read that started before the write is not kept', async () => {
    const s = setup();
    await s.decide();
    s.explain['ABC-1'] = ticket({ open: [] });
    // the page sees the new state at once, not the 10 s cache
    expect((await s.service.getTicket('ABC-1')).open).toEqual([]);
  });
});

describe('MasonActions.prDecision', () => {
  const sha = 'b'.repeat(40);
  const decision = { child: 'c1', sha, number: 7, url: 'https://example.test/pr/7', recommend: 'merge', why: 'ok', ask: '', open: [], fixed: [], recheck: [] };
  const prItem = { ...item, id: 'ABC-1-5', kind: 'pr_decision', child: 'c1', choices: ['merge'], decision };
  const merge = { action: 'merge', child: 'c1', sha, acceptRisk: false } as const;
  const pr = (first: object = ticket({ open: [prItem] }), enabled = true) => {
    const s = setup(first, enabled);
    return { ...s, go: (b: object = merge) => s.actions.prDecision('ws', 'ABC-1', b as never, s.log as never) };
  };

  it('merges, then runs the ticket', async () => {
    const s = pr();
    const res = await s.go();
    // one merge command, then one run, and the run is reported
    expect(s.cli.writes).toEqual(['merge ABC-1 c1', 'run ABC-1']);
    expect(res.job).toMatchObject({ key: 'ABC-1', state: 'running' });
  });

  it('sending to review only changes the status: no run', async () => {
    const s = pr();
    // one command, nothing paid after it
    expect(await s.go({ action: 'send-review', child: 'c1', sha })).toEqual({ job: null, notStarted: null });
    expect(s.cli.writes).toEqual(['send-review ABC-1 c1']);
  });

  it('recheck and a merge that is only pending start no run', async () => {
    const s = pr();
    // an answer only: nothing else happens and the ticket is free at once
    expect(await s.go({ action: 'recheck', child: 'c1', sha, text: 'q?' })).toEqual({ job: null, notStarted: null });
    s.cli.prDecisionResult = { ok: true, merged: false, pending: true };
    // GitHub has not finished: the page is told, no run starts
    expect(await s.go()).toEqual({ job: null, notStarted: 'merge_pending' });
    expect(s.cli.writes).toEqual(['recheck ABC-1 c1', 'merge ABC-1 c1']);
  });

  it('lets one of two parallel clicks through', async () => {
    const s = pr();
    const codes = await Promise.all([codeOf(s.go()), codeOf(s.go())]);
    // the second click meets a busy ticket, and only one merge was sent
    expect(codes).toEqual(['ok', 'MASON_BUSY']);
    expect(s.cli.writes).toEqual(['merge ABC-1 c1', 'run ABC-1']);
  });

  it.each([
    ['the switch is off', () => pr(ticket({ open: [prItem] }), false), {}, 'MASON_WRITES_DISABLED'],
    ['the decision is closed', () => pr(ticket({ open: [] })), {}, 'MASON_ITEM_CLOSED'],
    ['the engine is old and sends no decision', () => pr(ticket({ open: [{ ...prItem, decision: undefined }] })), {}, 'MASON_ITEM_CLOSED'],
    ['the child is not the one shown', () => pr(), { child: 'c2' }, 'MASON_ITEM_CLOSED'],
    ['Mason holds the ticket', () => pr(ticket({ open: [prItem], traps: [{ code: 'LOCKED', say: 'x' }] })), {}, 'MASON_BUSY'],
  ] as const)('writes nothing when %s', async (_name, make, over, code) => {
    const s = make();
    // the error reaches the page and no command reached Mason
    expect(await codeOf(s.go({ ...merge, ...over }))).toBe(code);
    expect(s.cli.writes).toEqual([]);
  });

  it('shows a refusal and frees the ticket, without a run', async () => {
    const s = pr();
    s.cli.onWrite = () => { throw new MasonCliError('MASON_REFUSED', 'old sha'); };
    // the refusal is logged as a failure and no run was tried
    expect(await codeOf(s.go())).toBe('MASON_REFUSED');
    expect(s.log.warn).toHaveBeenCalledTimes(1);
    expect(s.cli.writes).toEqual(['merge ABC-1 c1']);
    s.cli.onWrite = () => {};
    // the ticket can be tried again
    expect(await codeOf(s.go())).toBe('ok');
  });
});

describe('MasonActions.ticketAction', () => {
  const make = (place: string | null | Error = null, enabled = true) => {
    const peek = { 'ABC-1': place instanceof Error ? place : { key: 'ABC-1', title: 'T', type: 'Bug', status: 'To Do', board: place } };
    const explain: Record<string, unknown> = { 'ABC-1': ticket({ open: [] }) };
    const cli = new MockMasonCli({ peek, explain });
    const container = { config: {}, masonCli: cli, db: {} } as unknown as Container;
    const actions = new MasonActions(container, new MasonService(container), { writesEnabled: async () => enabled });
    return { cli, explain, go: (action: 'start' | 'archive' | 'restore' | 'continue' | 'restart') => actions.ticketAction('ws', 'ABC-1', { action }) };
  };

  it.each([
    ['start', ['run ABC-1'], true],
    ['archive', ['close ABC-1'], false],
    ['restore', ['reopen ABC-1'], false],
    ['continue', ['reopen ABC-1', 'run ABC-1'], true],
    ['restart', ['restart ABC-1', 'run ABC-1'], true],
  ] as const)('%s sends exactly its commands', async (action, writes, runs) => {
    const s = make();
    const res = await s.go(action);
    // only start, continue and start over go on with a paid run
    expect(s.cli.writes).toEqual(writes);
    expect(res.job !== null).toBe(runs);
  });

  it.each([
    ['active', 'MASON_REFUSED'],
    ['closed', 'MASON_REFUSED'],
    ['done', 'MASON_REFUSED'],
    ['old-flow', 'MASON_REFUSED'],
    [new NotFoundError('Jira has no such ticket'), 'not_found'],
  ])('does not start a ticket that is %s', async (place, code) => {
    const s = make(place);
    // `run` itself would take the key, so nothing may reach it
    expect(await codeOf(s.go('start'))).toBe(code);
    expect(s.cli.writes).toEqual([]);
  });

  it('a refused restart starts no run, and a run that cannot start is told', async () => {
    const s = make();
    s.cli.onWrite = () => { throw new MasonCliError('MASON_REFUSED', 'has code'); };
    expect(await codeOf(s.go('restart'))).toBe('MASON_REFUSED');
    expect(s.cli.writes).toEqual(['restart ABC-1']);
    s.cli.onWrite = (cmd) => { if (cmd.startsWith('run')) throw new Error('no'); };
    // the reset is done, so this is an answer and not an error
    expect(await s.go('restart')).toEqual({ job: null, notStarted: 'run_error' });
  });

  it('continue does not run a ticket that the run may close', async () => {
    const s = make('closed');
    s.explain['ABC-1'] = ticket({ open: [], traps: [closes] });
    // restored, but the paid run waits for a person
    expect(await s.go('continue')).toEqual({ job: null, notStarted: 'closes_ticket' });
    expect(s.cli.writes).toEqual(['reopen ABC-1']);
  });

  it('continue wakes a parked ticket before the run', async () => {
    const s = make('closed');
    s.explain['ABC-1'] = ticket({ open: [], park: 'stopped by hand' });
    expect((await s.go('continue')).job).not.toBeNull();
    // without `resume` the run would end at once and do nothing
    expect(s.cli.writes).toEqual(['reopen ABC-1', 'resume ABC-1', 'run ABC-1']);

    const failing = make('closed');
    failing.explain['ABC-1'] = ticket({ open: [], park: 'stopped by hand' });
    failing.cli.onWrite = (cmd) => { if (cmd.startsWith('resume')) throw new Error('no'); };
    // it is restored already, so this is an answer and not an error
    expect(await failing.go('continue')).toEqual({ job: null, notStarted: 'run_error' });
  });

  it('needs the switch, and refuses a second action while the ticket runs', async () => {
    const off = make(null, false);
    expect(await codeOf(off.go('archive'))).toBe('MASON_WRITES_DISABLED');
    expect(off.cli.writes).toEqual([]);
    const s = make();
    await s.go('start');
    expect(await codeOf(s.go('archive'))).toBe('MASON_BUSY');
  });
});
