import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { MasonDecision, MasonDecisionResult, MasonRunHandle, MasonRunJob, MasonRuns, MasonTicket } from '@devdigest/shared/contracts/mason.js';
import type { Container } from '../../platform/container.js';
import { AppError, ValidationError } from '../../platform/errors.js';
import { MasonCliError } from '../../platform/mason-errors.js';
import { isValidKey } from './helpers.js';
import { MasonRepository } from './repository.js';
import type { MasonService } from './service.js';

const JOB_KEEP_MS = 60 * 60 * 1000;

interface Job {
  view: MasonRunJob;
  handle: MasonRunHandle;
  endedAt: number | null;
}

const closesTicket = (ticket: MasonTicket) => ticket.traps.some((trap) => trap.code === 'RUN_CLOSES_TICKET');

/** The only writes of the cockpit: decide one open item, then run its ticket. At most one of them per ticket. */
export class MasonActions {
  /** Tickets with a decision or a run in progress. */
  private readonly busy = new Set<string>();
  // shortcut: the last run per ticket, in memory. A server stop kills the run and loses this record; Mason's own state stays.
  private readonly jobs = new Map<string, Job>();

  constructor(
    private readonly container: Container,
    private readonly service: MasonService,
    private readonly repo: Pick<MasonRepository, 'writesEnabled'> = new MasonRepository(container.db),
    private readonly now: () => number = () => Date.now(),
  ) {}

  async runs(workspaceId: string): Promise<MasonRuns> {
    for (const [key, job] of this.jobs) {
      if (job.endedAt !== null && this.now() - job.endedAt > JOB_KEEP_MS) this.jobs.delete(key);
    }
    return { writesEnabled: await this.repo.writesEnabled(workspaceId), jobs: [...this.jobs.values()].map((j) => ({ ...j.view })) };
  }

  async decide(workspaceId: string, key: string, d: MasonDecision, log?: FastifyBaseLogger): Promise<MasonDecisionResult> {
    await this.requireWrites(workspaceId);
    if (!isValidKey(key)) throw new ValidationError('Invalid ticket key');
    if (this.busy.has(key)) throw new MasonCliError('MASON_BUSY', 'Another action on this ticket is still running');
    this.busy.add(key);
    let running = false;
    try {
      await this.check(key, d);
      await this.audited(log, { key, item: d.itemId, action: d.reject ? 'reject' : 'approve' }, () =>
        this.container.masonCli.decide(d.itemId, d.reject),
      );
      // The decision is saved from here on. It can itself make the next run close the ticket.
      if (!d.confirmClose) {
        const after = await this.service.getFreshTicket(key).catch(() => null);
        if (!after) return { job: null, notStarted: 'state_unknown' };
        if (closesTicket(after)) return { job: null, notStarted: 'closes_ticket' };
      }
      const job = await this.start(key, log);
      running = true;
      return { job, notStarted: null };
    } finally {
      this.service.forget();
      if (!running) this.busy.delete(key);
    }
  }

  async cancel(workspaceId: string, key: string, log?: FastifyBaseLogger): Promise<MasonRuns> {
    await this.requireWrites(workspaceId);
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
    throw new MasonCliError('MASON_WRITES_DISABLED', 'Approve and Reject are turned off');
  }

  /** The item must still be open and be exactly what the owner saw. */
  private async check(key: string, d: MasonDecision): Promise<void> {
    const ticket = await this.service.getFreshTicket(key);
    const item = ticket.open.find((o) => o.id === d.itemId);
    if (!item) throw new MasonCliError('MASON_ITEM_CLOSED', 'This item is already closed');
    if (item.title !== d.title) throw new MasonCliError('MASON_ITEM_CLOSED', 'This item changed since you opened the page. Read it again.');
    if (!item.choices.includes(d.reject ? 'reject' : 'approve')) throw new ValidationError('Mason does not offer this choice for the item');
    if (ticket.traps.some((trap) => trap.code === 'LOCKED')) throw new MasonCliError('MASON_BUSY', 'Mason is working on this ticket now');
    if (closesTicket(ticket) && !d.confirmClose) throw new ValidationError('This run may close the ticket: confirm it first');
  }

  private async start(key: string, log?: FastifyBaseLogger): Promise<MasonRunJob> {
    const handle = await this.audited(log, { key, action: 'run' }, () => this.container.masonCli.startRun(key));
    const job: Job = {
      view: { jobId: randomUUID(), key, state: 'running', exitCode: null, tail: '', startedAt: new Date(this.now()).toISOString() },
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
      log?.info({ key, action: 'run', state: job.view.state, exitCode }, 'mason: write command ended');
    });
    return { ...job.view };
  }

  /** One log line per write command, also when it fails. Mason's own trace stays the record. */
  private async audited<T>(log: FastifyBaseLogger | undefined, line: object, run: () => Promise<T>): Promise<T> {
    try {
      const value = await run();
      log?.info({ ...line, ok: true }, 'mason: write command');
      return value;
    } catch (err) {
      const { exitCode } = ((err as AppError).details ?? {}) as { exitCode?: number };
      log?.warn({ ...line, ok: false, code: err instanceof AppError ? err.code : 'unknown', exitCode }, 'mason: write command');
      throw err;
    }
  }
}
