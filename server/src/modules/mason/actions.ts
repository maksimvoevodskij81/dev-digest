import { randomUUID } from 'node:crypto';
import type { MasonDecision, MasonDecisionResult, MasonPrDecisionBody, MasonRunHandle, MasonRunJob, MasonRuns, MasonTestBody, MasonTicket, MasonTicketAction } from '@devdigest/shared/contracts/mason.js';
import type { Container } from '../../platform/container.js';
import { AppError, ValidationError } from '../../platform/errors.js';
import { MasonCliError } from '../../platform/mason-errors.js';
import { isValidKey } from './helpers.js';
import { MasonRepository } from './repository.js';
import type { MasonService } from './service.js';

const JOB_KEEP_MS = 60 * 60 * 1000;

interface AuditLog {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

interface Job {
  view: MasonRunJob;
  handle: MasonRunHandle;
  endedAt: number | null;
}

/** The engine choice a decision stands for: the item must list it. */
const choiceOf = (d: MasonDecision) => (d.reject ? 'reject' : d.noDevdigest ? 'approve-no-devdigest' : 'approve');

const closesTicket = (ticket: MasonTicket) => ticket.traps.some((trap) => trap.code === 'RUN_CLOSES_TICKET');

/** The only writes of the cockpit: decide one open item, add, archive, restore or restart a ticket, or test a child. At most one of them per ticket. */
export class MasonActions {
  /** Tickets with a decision or a run in progress. */
  private readonly busy = new Set<string>();
  // shortcut: the last run per ticket, in memory. A server stop kills the run and loses this record; Mason's own state stays.
  private readonly jobs = new Map<string, Job>();

  constructor(
    private readonly container: Container,
    private readonly service: MasonService,
    private readonly repo: Pick<MasonRepository, 'writesEnabled' | 'translateEnabled'> = new MasonRepository(container.db),
    private readonly now: () => number = () => Date.now(),
  ) {}

  async runs(workspaceId: string): Promise<MasonRuns> {
    for (const [key, job] of this.jobs) {
      if (job.endedAt !== null && this.now() - job.endedAt > JOB_KEEP_MS) this.jobs.delete(key);
    }
    return { writesEnabled: await this.repo.writesEnabled(workspaceId), jobs: [...this.jobs.values()].map((j) => ({ ...j.view })) };
  }

  async decide(workspaceId: string, key: string, d: MasonDecision, log?: AuditLog): Promise<MasonDecisionResult> {
    await this.requireWrites(workspaceId);
    return this.exclusive(key, async () => {
      await this.check(key, d);
      await this.audited(log, { key, item: d.itemId, action: choiceOf(d) }, () =>
        this.container.masonCli.decide(d.itemId, d.reject, d.noDevdigest),
      );
      return this.runAfter(key, d.confirmClose, log);
    });
  }

  /** Reads and changes no ticket. Only its own switch counts: a new text costs one small model call. */
  async translate(workspaceId: string, text: string): Promise<{ text: string }> {
    if (!(await this.repo.translateEnabled(workspaceId))) throw new ValidationError('Translate is off in Settings');
    return { text: await this.container.masonCli.translate(text) };
  }

  /** Merge, send to review, finish or recheck of a green PR. The page names the child and sha it showed; Mason checks them again. */
  async prDecision(workspaceId: string, key: string, b: MasonPrDecisionBody, log?: AuditLog): Promise<MasonDecisionResult> {
    await this.requireWrites(workspaceId);
    return this.exclusive(key, async () => {
      const ticket = await this.service.getFreshTicket(key);
      const shown = ticket.open.find((o) => o.kind === 'pr_decision' && o.decision?.child === b.child);
      if (!shown) throw new MasonCliError('MASON_ITEM_CLOSED', 'This PR decision is closed or changed. Read the ticket again.');
      if (ticket.traps.some((trap) => trap.code === 'LOCKED')) throw new MasonCliError('MASON_BUSY', 'Mason is working on this ticket now');
      const out = await this.audited(log, { key, item: shown.id, action: b.action }, () =>
        this.container.masonCli.prDecision({ key, ...b }),
      );
      // A recheck only answers, and sending to review only changes the status. A merge that GitHub has not finished leaves the item open: no run yet.
      if (b.action === 'recheck' || b.action === 'send-review') return { job: null, notStarted: null };
      if (out.pending === true) return { job: null, notStarted: 'merge_pending' };
      return this.runAfter(key, false, log);
    });
  }

  /** Requests to the test environment. Changes no ticket; the result is read with `explain` when the job ends. */
  async test(workspaceId: string, key: string, body: MasonTestBody, log?: AuditLog): Promise<MasonDecisionResult> {
    await this.requireWrites(workspaceId);
    return this.exclusive(key, async () => ({ job: await this.start(key, log, body), notStarted: null }));
  }

  /** Add, archive, restore, continue (= restore) or start over. `start`, `continue` and `restart` go on with a paid run. */
  async ticketAction(workspaceId: string, key: string, { action }: MasonTicketAction, log?: AuditLog): Promise<MasonDecisionResult> {
    await this.requireWrites(workspaceId);
    return this.exclusive(key, async () => {
      if (action === 'start') {
        // `run` takes any key: it would go on with a ticket that is there already, and keep one that Jira does not have
        const { board } = await this.service.peek(key);
        if (board !== null) throw new MasonCliError('MASON_REFUSED', `Mason knows ${key} already (${board})`);
        return { job: await this.start(key, log), notStarted: null };
      }
      const cmd = ({ archive: 'close', restore: 'reopen', continue: 'reopen', restart: 'restart' } as const)[action];
      await this.audited(log, { key, action }, () => this.container.masonCli.ticketCommand(cmd, key));
      if (action === 'continue') {
        // a run does nothing on a parked ticket (a cancelled run parks it when it is archived), so wake it first
        const back = await this.service.getFreshTicket(key).catch(() => null);
        if (back?.park && !closesTicket(back)) {
          const awake = await this.audited(log, { key, action: 'resume' }, () => this.container.masonCli.ticketCommand('resume', key)).then(() => true, () => false);
          if (!awake) return { job: null, notStarted: 'run_error' };
        }
        // a restored ticket has a history: the same guard as after a decision
        return this.runAfter(key, false, log);
      }
      if (action !== 'restart') return { job: null, notStarted: null };
      const job = await this.start(key, log).catch(() => null);
      return { job, notStarted: job ? null : 'run_error' };
    });
  }

  /** One write at a time per ticket; the slot stays taken while a started run goes on. */
  private async exclusive(key: string, work: () => Promise<MasonDecisionResult>): Promise<MasonDecisionResult> {
    if (!isValidKey(key)) throw new ValidationError('Invalid ticket key');
    if (this.busy.has(key)) throw new MasonCliError('MASON_BUSY', 'Another action on this ticket is still running');
    this.busy.add(key);
    let result: MasonDecisionResult | undefined;
    try {
      result = await work();
      return result;
    } finally {
      this.service.forget();
      if (!result?.job) this.busy.delete(key);
    }
  }

  /** The write is saved from here on. It can itself make the next run close the ticket. */
  private async runAfter(key: string, confirmClose: boolean, log?: AuditLog): Promise<MasonDecisionResult> {
    if (!confirmClose) {
      const after = await this.service.getFreshTicket(key).catch(() => null);
      if (!after) return { job: null, notStarted: 'state_unknown' };
      if (closesTicket(after)) return { job: null, notStarted: 'closes_ticket' };
    }
    const job = await this.start(key, log).catch(() => null);
    return job ? { job, notStarted: null } : { job: null, notStarted: 'run_error' };
  }

  /** Works with the switch off too: it can only stop a run that was started here. */
  async cancel(workspaceId: string, key: string, log?: AuditLog): Promise<MasonRuns> {
    const job = this.jobs.get(key);
    if (job?.view.state === 'running') {
      job.view.state = 'cancelled';
      job.handle.cancel();
      log?.info({ key, action: 'cancel run' }, 'mason: write command');
    }
    return this.runs(workspaceId);
  }

  private async requireWrites(workspaceId: string): Promise<void> {
    if (await this.repo.writesEnabled(workspaceId)) return;
    throw new MasonCliError('MASON_WRITES_DISABLED', 'The Mason buttons are turned off');
  }

  /** The item must still be open and be exactly what the owner saw. */
  private async check(key: string, d: MasonDecision): Promise<void> {
    const ticket = await this.service.getFreshTicket(key);
    const item = ticket.open.find((o) => o.id === d.itemId);
    if (!item) throw new MasonCliError('MASON_ITEM_CLOSED', 'This item is already closed');
    if (item.title !== d.title) throw new MasonCliError('MASON_ITEM_CLOSED', 'This item changed since you opened the page. Read it again.');
    if ((d.reject && d.noDevdigest) || !item.choices.includes(choiceOf(d))) throw new ValidationError('Mason does not offer this choice for the item');
    if (ticket.traps.some((trap) => trap.code === 'LOCKED')) throw new MasonCliError('MASON_BUSY', 'Mason is working on this ticket now');
    if (closesTicket(ticket) && !d.confirmClose) throw new ValidationError('This run may close the ticket: confirm it first');
  }

  /** A run, or with `test` the checks of that child. */
  private async start(key: string, log?: AuditLog, test?: MasonTestBody): Promise<MasonRunJob> {
    const action = test ? 'test' : 'run';
    const handle = await this.audited(log, { key, action }, () =>
      test ? this.container.masonCli.startTest(key, test) : this.container.masonCli.startRun(key),
    );
    const job: Job = {
      view: { jobId: randomUUID(), key, state: 'running', exitCode: null, tail: '', startedAt: new Date(this.now()).toISOString(), ...(test && { kind: 'test' as const, child: test.child }) },
      handle,
      endedAt: null,
    };
    this.jobs.set(key, job);
    void handle.done.then(({ exitCode, tail }) => {
      if (job.view.state === 'running') job.view.state = exitCode === 0 ? 'finished' : 'failed';
      Object.assign(job.view, { exitCode, tail });
      job.endedAt = this.now();
      this.busy.delete(key);
      this.service.forget();
      log?.info({ key, action, state: job.view.state, exitCode }, 'mason: write command ended');
    });
    return { ...job.view };
  }

  /** One log line per write command, also when it fails. Mason's own trace stays the record. */
  private async audited<T>(log: AuditLog | undefined, line: { key: string; item?: string; action: string }, run: () => Promise<T>): Promise<T> {
    try {
      const value = await run();
      // a run or a test has only started here: no exit code yet
      log?.info({ ...line, ok: true, ...(line.action !== 'run' && line.action !== 'test' && { exitCode: 0 }) }, 'mason: write command');
      return value;
    } catch (err) {
      const { exitCode } = ((err as AppError).details ?? {}) as { exitCode?: number };
      log?.warn({ ...line, ok: false, code: err instanceof AppError ? err.code : 'unknown', exitCode }, 'mason: write command');
      throw err;
    }
  }
}
