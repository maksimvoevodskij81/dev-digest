import type { LLMProvider, Provider } from '@devdigest/shared';
import type {
  EvalBatch,
  EvalBlockReason,
  EvalRunAllResult,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import type { Container } from '../../platform/container.js';
import { type LlmContext } from '../../platform/llm-routing.js';
import type { Db, DbExecutor, DbTx } from '../../db/client.js';
import { AppError, ConfigError, NotFoundError } from '../../platform/errors.js';
import { isUniqueViolation } from '../../platform/db-errors.js';
import { EvalRepository, type OwnerRef, type RunAllCandidate } from './repository.js';
import {
  EvalRunService,
  type EvalEstimator,
  type EvalLogger,
  type PreparedRun,
  type RunEstimate,
} from './run-service.js';
import { BATCH_DEADLINE_ERROR, EXECUTION_TIMEOUT_MS, MAX_BATCH_EXECUTIONS } from './constants.js';
import {
  batchItemFrom,
  exceedsBatchCap,
  orderBatchOwners,
  resolveSkillHost,
  runAllRowFrom,
  runnerDeadlineMs,
  type BatchItemSource,
} from './estimate.js';
import { evalLlmContext, toBatch } from './helpers.js';
import { safeErrorMessage } from './redact.js';

const MAX_SERIALIZATION_RETRIES = 3;
const ACTIVE_BATCH_MESSAGE = 'A Run all batch is already active';

type BatchRepo = Pick<
  EvalRepository,
  | 'runAllCandidates'
  | 'activeBatch'
  | 'latestBatch'
  | 'getBatch'
  | 'insertBatch'
  | 'insertBatchItems'
  | 'batchItems'
  | 'batchRuns'
  | 'setBatchStatus'
  | 'finish'
  | 'activeRunFor'
> &
  // Optional so stubbed repos without it behave as personal (no source repos).
  Partial<Pick<EvalRepository, 'caseSourceRepos'>>;

type BatchRuns = Pick<EvalRunService, 'prepareRun' | 'execute' | 'createQueued'>;

export interface EvalBatchServiceDeps {
  repo?: BatchRepo;
  /** Prepares, inserts and executes runs. Default: an `EvalRunService` built from the container. */
  runs?: BatchRuns;
  /** Quote stored on each batch run (SA-2). Absent / failing -> no estimate. */
  estimator?: EvalEstimator;
  /** Runs `fn` in ONE REPEATABLE READ transaction. */
  runInTx?: <T>(fn: (tx: DbExecutor) => Promise<T>) => Promise<T>;
  /** Savepoint inside the admission transaction: a failure rolls back only `fn`. */
  savepoint?: <T>(tx: DbExecutor, fn: (tx: DbExecutor) => Promise<T>) => Promise<T>;
  /** Schedules the runner AFTER the admission transaction committed. */
  schedule?: (job: () => Promise<void>) => void;
  /** Runner deadline of one run. Default: `runnerDeadlineMs(executions, EXECUTION_TIMEOUT_MS)`. */
  deadlineMs?: (executions: number) => number;
  /** True when the provider has an API key (no model call). Default: resolves the adapter. */
  keyCheck?: (provider: Provider, ctx: LlmContext) => Promise<boolean>;
  logger?: EvalLogger;
}

/** Thrown inside the admission tx when the one-active-batch index rejects the batch insert. */
class ActiveBatchViolation extends Error {}

function isSerializationFailure(err: unknown): boolean {
  let cur: unknown = err;
  for (let i = 0; i < 5 && cur && typeof cur === 'object'; i += 1) {
    const e = cur as { code?: unknown; cause?: unknown };
    if (e.code === '40001') return true;
    cur = e.cause;
  }
  return false;
}

function ownerKey(o: OwnerRef): string {
  return `${o.kind}:${o.id}`;
}

function keyId(r: Resolved, perOwner: boolean): string {
  return perOwner ? `${r.host!.provider}:${r.owner.kind}:${r.owner.id}` : r.host!.provider;
}

/** Candidate + the host that decides provider/model (agents: itself; skills: P-20 pick). */
interface Resolved {
  owner: OwnerRef;
  cand: RunAllCandidate;
  host: { id: string; name: string; provider: Provider } | null;
}

type Entry =
  | { src: BatchItemSource; prepared?: undefined; input?: undefined }
  | { src: null; prepared: PreparedRun; input: { host_agent_id?: string }; base: Resolved; estimate: RunEstimate | null };

type Base = Pick<
  Extract<BatchItemSource, { outcome: 'skip' }>,
  'owner_kind' | 'owner_id' | 'owner_name' | 'host_agent'
>;

function baseOf(r: Resolved): Base {
  return {
    owner_kind: r.cand.kind,
    owner_id: r.cand.id,
    owner_name: r.cand.name,
    host_agent: r.cand.kind === 'skill' && r.host ? { id: r.host.id, name: r.host.name } : null,
  };
}

/**
 * Application service: "Run all evals". `confirm` admits a batch in ONE REPEATABLE READ transaction
 * (freeze with `prepareRun`, cap on the frozen inputs, one savepoint per run insert) and schedules
 * the contained runner; `runBatch` runs the queued runs one at a time and always advances.
 * Writes ONLY eval tables.
 */
export class EvalBatchService {
  private repo: BatchRepo;
  private runs: BatchRuns;
  private estimator: EvalEstimator | undefined;
  private runInTx: NonNullable<EvalBatchServiceDeps['runInTx']>;
  private savepoint: NonNullable<EvalBatchServiceDeps['savepoint']>;
  private schedule: NonNullable<EvalBatchServiceDeps['schedule']>;
  private deadlineFor: NonNullable<EvalBatchServiceDeps['deadlineMs']>;
  private keyCheck: NonNullable<EvalBatchServiceDeps['keyCheck']>;
  private logger: EvalLogger | undefined;

  constructor(
    container: Container,
    deps: EvalBatchServiceDeps = {},
  ) {
    this.repo = deps.repo ?? new EvalRepository(container.db);
    this.estimator = deps.estimator;
    this.runs = deps.runs ?? new EvalRunService(container, { ...(deps.estimator ? { estimator: deps.estimator } : {}), ...(deps.logger ? { logger: deps.logger } : {}) });
    this.runInTx =
      deps.runInTx ??
      (<T>(fn: (tx: DbExecutor) => Promise<T>) =>
        (container.db as Db).transaction((tx) => fn(tx), { isolationLevel: 'repeatable read' }));
    this.savepoint =
      deps.savepoint ?? (<T>(tx: DbExecutor, fn: (tx: DbExecutor) => Promise<T>) => (tx as DbTx).transaction((sp) => fn(sp)));
    this.schedule =
      deps.schedule ??
      ((job) => {
        setImmediate(() => {
          job().catch((err) => this.logger?.error({ err: safeErrorMessage(err) }, 'eval: batch runner crashed'));
        });
      });
    this.deadlineFor = deps.deadlineMs ?? ((n) => runnerDeadlineMs(n, EXECUTION_TIMEOUT_MS));
    this.keyCheck =
      deps.keyCheck ??
      (async (provider, ctx) => {
        try {
          await (container.llm(provider, ctx) as Promise<LLMProvider> | LLMProvider);
          return true;
        } catch (err) {
          if (err instanceof ConfigError) return false;
          throw err;
        }
      });
    this.logger = deps.logger;
  }

  // ---- admission -------------------------------------------------------------

  /**
   * Admit a batch. 409 `batch_active` (details `{ batch_id }`) when one is active, 422
   * `too_many_executions` when the frozen inputs exceed the cap (nothing is written). Returns one
   * row per owner (queued / skipped / error) and schedules the runner after the commit.
   */
  async confirm(ws: string): Promise<EvalRunAllResult> {
    const resolved = await this.resolveOwners(ws);
    const keys = await this.keyMap(ws, resolved);

    let serializationRetries = 0;
    let attempts = 0;
    for (;;) {
      attempts += 1;
      try {
        const out = await this.runInTx((tx) => this.admit(tx, ws, resolved, keys));
        if (out.queuedRuns > 0) this.schedule(() => this.runBatch(ws, out.batchId));
        return { batch_id: out.batchId, rows: out.rows };
      } catch (err) {
        if (isSerializationFailure(err) && serializationRetries < MAX_SERIALIZATION_RETRIES) {
          serializationRetries += 1;
          continue;
        }
        if (err instanceof ActiveBatchViolation) {
          const active = await this.repo.activeBatch(ws);
          if (active) throw new AppError('batch_active', ACTIVE_BATCH_MESSAGE, 409, { batch_id: active.id });
          // The winner finished between the failed insert and the lookup: try again.
          if (attempts <= MAX_SERIALIZATION_RETRIES) continue;
          throw new AppError('batch_active', ACTIVE_BATCH_MESSAGE, 409);
        }
        throw err;
      }
    }
  }

  private async resolveOwners(ws: string): Promise<Resolved[]> {
    const candidates = await this.repo.runAllCandidates(ws);
    const listed = candidates
      .filter((c) => c.kind === 'skill' || c.enabled)
      .map((cand) => ({ cand, owner_kind: cand.kind, owner_name: cand.name, owner_id: cand.id }));
    return orderBatchOwners(listed).map(({ cand }): Resolved => {
      const owner: OwnerRef = { kind: cand.kind, id: cand.id };
      if (cand.kind === 'agent') {
        const host = cand.provider ? { id: cand.id, name: cand.name, provider: cand.provider as Provider } : null;
        return { owner, cand, host };
      }
      const pick = resolveSkillHost(cand.latestRunHostId, cand.linkedAgents);
      const host = pick ? { id: pick.id, name: pick.name, provider: pick.provider as Provider } : null;
      return { owner, cand, host };
    });
  }

  /**
   * Keys by `keyId`: one check per provider for personal owners, one per owner when its cases come
   * from repos (the work profile can route that owner to another provider).
   */
  private async keyMap(ws: string, resolved: readonly Resolved[]): Promise<Map<string, boolean>> {
    const byKeyId = new Map<string, boolean>();
    // Result per OWNER: remembers the exact key id the owner was checked with, so one owner's
    // provider-level entry never decides another owner's outcome.
    const byOwner = new Map<string, boolean>();
    for (const r of resolved) {
      if (!r.host) continue;
      const repos = (await this.repo.caseSourceRepos?.(ws, r.owner)) ?? [];
      const id = keyId(r, repos.length > 0);
      let ok = byKeyId.get(id);
      if (ok === undefined) {
        ok = await this.keyCheck(r.host.provider, evalLlmContext(ws, repos, r.cand.model ?? ''));
        byKeyId.set(id, ok);
      }
      byOwner.set(ownerKey(r.owner), ok);
    }
    return byOwner;
  }

  private async admit(
    tx: DbExecutor,
    ws: string,
    resolved: readonly Resolved[],
    keys: ReadonlyMap<string, boolean>,
  ): Promise<{ batchId: string; rows: EvalRunAllResult['rows']; queuedRuns: number }> {
    // 1. Freeze every candidate with the SAME prepareRun the single start uses (locks owners in order).
    const entries: Entry[] = [];
    for (const r of resolved) entries.push(await this.freeze(tx, ws, r, keys));

    // 2. Cap on exactly the frozen inputs. Nothing has been written yet.
    const prepared = entries.flatMap((e) => (e.prepared ? [e.prepared] : []));
    if (exceedsBatchCap(prepared)) {
      const total = prepared.reduce((sum, p) => sum + p.executions, 0);
      throw new AppError(
        'too_many_executions',
        `Run all would start ${total} executions; the limit is ${MAX_BATCH_EXECUTIONS}.`,
        422,
        { total_executions: total, max_executions: MAX_BATCH_EXECUTIONS },
      );
    }
    const totalExecutions = prepared.reduce((sum, p) => sum + p.executions, 0);

    // 3. Batch row: the partial unique index lets one active batch per workspace in.
    let batchId: string;
    try {
      const batch = await this.runBatchInsert(tx, ws, totalExecutions);
      batchId = batch;
    } catch (err) {
      if (isUniqueViolation(err)) throw new ActiveBatchViolation();
      throw err;
    }

    // 4. One savepoint per run insert: a manual start that won the race skips only that owner.
    const items: BatchItemSource[] = [];
    for (const e of entries) {
      if (e.src) {
        items.push(e.src);
        continue;
      }
      const base = baseOf(e.base);
      try {
        const row = await this.savepoint(tx, (sp) =>
          this.runs.createQueued(sp, e.prepared, { batchId, estimate: e.estimate }),
        );
        items.push({
          ...base,
          outcome: 'prepared',
          run_id: row.id,
          executions: e.prepared.executions,
          estimate: e.estimate,
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          items.push({ ...base, outcome: 'skip', reason: 'run_active' });
        } else {
          items.push({ ...base, outcome: 'error', message: safeErrorMessage(err) });
        }
      }
    }

    const dtos = items.map(batchItemFrom);
    await this.repo.insertBatchItems(
      tx,
      dtos.map((d, position) => ({
        batchId,
        position,
        ownerKind: d.owner_kind,
        ownerId: d.owner_id,
        ownerName: d.owner_name,
        hostAgentId: d.host_agent?.id ?? null,
        hostAgentName: d.host_agent?.name ?? null,
        outcome: d.outcome,
        reason: d.reason,
        message: d.message,
        runId: d.run_id,
        executions: d.executions,
        estimatedCostUsd: d.estimate?.cost_usd ?? null,
        estimatedDurationMs: d.estimate?.duration_ms ?? null,
      })),
    );
    const queuedRuns = dtos.filter((d) => d.outcome === 'queued').length;
    // A batch without a queued run has nothing to wait for: store it as `done` so its id resolves.
    if (queuedRuns === 0) await this.repo.setBatchStatus(ws, batchId, 'done', true, tx);
    return { batchId, rows: dtos.map(runAllRowFrom), queuedRuns };
  }

  private async runBatchInsert(tx: DbExecutor, ws: string, totalExecutions: number): Promise<string> {
    const row = await this.repo.insertBatch(tx, {
      workspaceId: ws,
      status: 'active',
      maxExecutions: MAX_BATCH_EXECUTIONS,
      totalExecutions,
    });
    return row.id;
  }

  /** One owner: typed skip, error, or frozen inputs (+ best-effort quote). */
  private async freeze(
    tx: DbExecutor,
    ws: string,
    r: Resolved,
    keys: ReadonlyMap<string, boolean>,
  ): Promise<Entry> {
    const base = baseOf(r);
    const skip = (reason: EvalBlockReason): Entry => ({ src: { ...base, outcome: 'skip', reason } });
    // Same reason order as the estimate (SA-1).
    if (r.cand.kind === 'skill' && !r.host) return skip('no_host_agent');
    if (r.cand.casesActive === 0) return skip('no_active_cases');
    if (r.host && keys.get(ownerKey(r.owner)) === false) {
      return skip('missing_api_key');
    }
    if (await this.repo.activeRunFor(ws, r.owner, tx)) return skip('run_active');

    const input = r.cand.kind === 'skill' ? { host_agent_id: r.host!.id } : {};
    try {
      const prepared = await this.savepoint(tx, (sp) => this.runs.prepareRun(sp, ws, r.owner, input));
      const estimate = await this.quote(ws, r.owner, prepared);
      return { src: null, prepared, input, base: r, estimate };
    } catch (err) {
      if (err instanceof AppError) {
        if (err.code === 'no_active_cases' || err.code === 'missing_api_key' || err.code === 'too_many_executions') {
          return skip(err.code);
        }
      }
      return { src: { ...base, outcome: 'error', message: safeErrorMessage(err) } };
    }
  }

  private async quote(ws: string, owner: OwnerRef, prepared: PreparedRun): Promise<RunEstimate | null> {
    if (!this.estimator) return null;
    try {
      const e = await this.estimator(ws, owner, prepared.estimateScope);
      return { cost_usd: e.cost_usd, duration_ms: e.duration_ms };
    } catch (err) {
      this.logger?.warn({ owner, error: safeErrorMessage(err) }, 'eval: batch estimate unavailable');
      return null;
    }
  }

  // ---- runner ----------------------------------------------------------------

  /**
   * Contained sequential runner. Each queued run gets try/catch AND a runner deadline; a run that
   * rejects or exceeds it is failed (terminal-once) and the batch moves on. Never throws; the
   * batch ends `done` (only if still `active`). L-P1: a timed-out provider call cannot be cancelled
   * and may overlap the next run.
   */
  async runBatch(ws: string, batchId: string): Promise<void> {
    try {
      const items = await this.repo.batchItems(ws, batchId);
      for (const item of items) {
        if (item.outcome !== 'queued' || !item.runId) continue;
        const batch = await this.repo.getBatch(ws, batchId);
        if (!batch || batch.status !== 'active') return;
        await this.runOne(ws, item.runId, item.executions);
      }
    } catch (err) {
      this.logger?.error({ batchId, error: safeErrorMessage(err) }, 'eval: batch runner failed');
    } finally {
      await this.repo.setBatchStatus(ws, batchId, 'done', true).catch(() => undefined);
    }
  }

  private async runOne(ws: string, runId: string, executions: number): Promise<void> {
    const ms = this.deadlineFor(executions);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<'deadline'>((resolve) => {
      timer = setTimeout(() => resolve('deadline'), ms);
    });
    try {
      const outcome = await Promise.race([this.runs.execute(ws, runId).then(() => 'ok' as const), deadline]);
      if (outcome === 'deadline') {
        this.logger?.warn({ runId, deadlineMs: ms }, 'eval: batch run deadline exceeded');
        await this.failIfActive(ws, runId, BATCH_DEADLINE_ERROR);
      }
    } catch (err) {
      await this.failIfActive(ws, runId, safeErrorMessage(err));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** `finish` is terminal-once, so a run that already ended is left alone. */
  private async failIfActive(ws: string, runId: string, error: string): Promise<void> {
    try {
      await this.repo.finish(ws, runId, { status: 'failed', error });
    } catch (err) {
      this.logger?.error({ runId, error: safeErrorMessage(err) }, 'eval: could not fail a batch run');
    }
  }

  // ---- read ------------------------------------------------------------------

  /** The active batch, else the latest finished or interrupted one; `[]` when none ever ran. */
  async current(ws: string): Promise<EvalBatch[]> {
    const row = (await this.repo.activeBatch(ws)) ?? (await this.repo.latestBatch(ws));
    return row ? [await this.load(ws, row)] : [];
  }

  async get(ws: string, id: string): Promise<EvalBatch> {
    const row = await this.repo.getBatch(ws, id);
    if (!row) throw new NotFoundError('Batch not found');
    return this.load(ws, row);
  }

  private async load(ws: string, row: NonNullable<Awaited<ReturnType<BatchRepo['getBatch']>>>): Promise<EvalBatch> {
    const [items, runs] = await Promise.all([this.repo.batchItems(ws, row.id), this.repo.batchRuns(ws, row.id)]);
    return toBatch(row, items, runs);
  }
}
