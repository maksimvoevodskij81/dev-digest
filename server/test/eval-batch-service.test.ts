import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/platform/container.js';
import { AppError } from '../src/platform/errors.js';
import { EvalBatchService, type EvalBatchServiceDeps } from '../src/modules/eval/batch-service.js';
import type { OwnerRef, RunAllCandidate } from '../src/modules/eval/repository.js';

/**
 * Batch service with in-memory fakes at the repository / run-service boundary. No DB, no network.
 * The clock is fixed; the runner deadline is a few real milliseconds so a call that never settles
 * is cut off quickly.
 */

const WS = 'ws-1';
const NOW = new Date('2026-12-10T10:00:00.000Z');
const uniqueViolation = () => Object.assign(new Error('duplicate key value'), { code: '23505' });

function agent(id: string, name: string, over: Partial<RunAllCandidate> = {}): RunAllCandidate {
  return {
    kind: 'agent',
    id,
    name,
    enabled: true,
    provider: 'openrouter',
    model: 'm-1',
    casesActive: 2,
    linkedAgents: [],
    latestRunHostId: null,
    ...over,
  };
}

function skill(id: string, name: string, hostId: string | null, over: Partial<RunAllCandidate> = {}): RunAllCandidate {
  return {
    kind: 'skill',
    id,
    name,
    enabled: true,
    provider: null,
    model: null,
    casesActive: 2,
    linkedAgents: hostId ? [{ id: hostId, name: 'host', provider: 'openrouter' }] : [],
    latestRunHostId: null,
    ...over,
  };
}

interface BatchRow {
  id: string;
  workspaceId: string;
  status: 'active' | 'done' | 'interrupted';
  maxExecutions: number;
  totalExecutions: number;
  createdAt: Date;
  finishedAt: Date | null;
}

class FakeRepo {
  candidates: RunAllCandidate[] = [];
  batches: BatchRow[] = [];
  items: Record<string, unknown>[] = [];
  /** Owner ids that already have a queued/running run. */
  active = new Set<string>();
  insertBatchError: Error | null = null;
  finished: { runId: string; patch: { status: string; error?: string | null } }[] = [];
  insertBatchCalls = 0;
  insertItemsCalls = 0;

  /** Owner id -> source repos of its cases (default: none = personal). */
  sourceRepos: Record<string, string[]> = {};
  async runAllCandidates() {
    return this.candidates;
  }
  async caseSourceRepos(_ws: string, owner: OwnerRef) {
    return this.sourceRepos[owner.id] ?? [];
  }
  async activeRunFor(_ws: string, owner: OwnerRef) {
    return this.active.has(owner.id) ? ({ id: `active-${owner.id}` } as never) : undefined;
  }
  async activeBatch() {
    return this.batches.find((b) => b.status === 'active');
  }
  async latestBatch() {
    return this.batches[this.batches.length - 1];
  }
  async getBatch(_ws: string, id: string) {
    return this.batches.find((b) => b.id === id);
  }
  async insertBatch(_tx: unknown, input: { workspaceId: string; status: 'active'; maxExecutions: number; totalExecutions: number }) {
    this.insertBatchCalls += 1;
    if (this.insertBatchError) throw this.insertBatchError;
    const row: BatchRow = { id: `batch-${this.batches.length + 1}`, ...input, createdAt: NOW, finishedAt: null };
    this.batches.push(row);
    return row as never;
  }
  async insertBatchItems(_tx: unknown, rows: Record<string, unknown>[]) {
    this.insertItemsCalls += 1;
    this.items.push(...rows);
  }
  async batchItems(_ws: string, batchId: string) {
    return this.items.filter((i) => i.batchId === batchId) as never;
  }
  async batchRuns() {
    return [];
  }
  async setBatchStatus(_ws: string, id: string, status: BatchRow['status'], onlyIfActive = false) {
    const b = this.batches.find((x) => x.id === id);
    if (!b || (onlyIfActive && b.status !== 'active')) return false;
    b.status = status;
    b.finishedAt = NOW;
    return true;
  }
  async finish(_ws: string, runId: string, patch: { status: string; error?: string | null }) {
    this.finished.push({ runId, patch });
    return true;
  }
}

class FakeRuns {
  prepared: string[] = [];
  created: string[] = [];
  executed: string[] = [];
  inFlight = 0;
  maxInFlight = 0;
  /** Per owner id: executions of its frozen inputs (default 4). */
  executionsOf: Record<string, number> = {};
  /** Owner ids whose run insert hits the active-run unique index. */
  insertViolation = new Set<string>();
  /** Per run id behaviour of `execute`; default resolves at once. */
  behaviour: Record<string, () => Promise<void>> = {};
  private runIdOf = new Map<unknown, string>();

  async prepareRun(_tx: unknown, _ws: string, owner: OwnerRef) {
    this.prepared.push(owner.id);
    const prepared = {
      arms: owner.kind === 'skill' ? 2 : 1,
      executions: this.executionsOf[owner.id] ?? 4,
      estimateScope: { trials: 1 },
      values: { ownerId: owner.id },
    };
    return prepared as never;
  }
  async createQueued(_tx: unknown, prepared: { values: { ownerId: string } }) {
    const ownerId = prepared.values.ownerId;
    if (this.insertViolation.has(ownerId)) throw uniqueViolation();
    this.created.push(ownerId);
    const id = `run-${ownerId}`;
    this.runIdOf.set(prepared, id);
    return { id } as never;
  }
  async execute(_ws: string, runId: string) {
    this.executed.push(runId);
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      await (this.behaviour[runId]?.() ?? Promise.resolve());
    } finally {
      this.inFlight -= 1;
    }
  }
}

function setup(over: Partial<EvalBatchServiceDeps> = {}) {
  const repo = new FakeRepo();
  const runs = new FakeRuns();
  const jobs: (() => Promise<void>)[] = [];
  const service = new EvalBatchService({} as Container, {
    repo: repo as never,
    runs: runs as never,
    runInTx: (fn) => fn({} as never),
    savepoint: (tx, fn) => fn(tx),
    schedule: (job) => {
      jobs.push(job);
    },
    deadlineMs: () => 20,
    keyCheck: async () => true,
    ...over,
  });
  return { repo, runs, jobs, service };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('EvalBatchService.confirm', () => {
  it('3 owners, one running -> 2 queued + 1 skipped (no 409)', async () => {
    const { repo, service } = setup();
    repo.candidates = [agent('a1', 'Alpha'), agent('a2', 'Beta'), skill('s1', 'Skill', 'a1')];
    repo.active.add('a2');

    const result = await service.confirm(WS);

    // Expected: the running owner is skipped with run_active, the other two are queued.
    expect(result.rows.map((r) => `${r.owner_id}:${r.outcome}:${r.reason}`)).toEqual([
      'a1:queued:null',
      'a2:skipped:run_active',
      's1:queued:null',
    ]);
    // Expected: the batch stores all three rows (report survives reload).
    expect(repo.items).toHaveLength(3);
  });

  it('insert unique violation on one owner -> only that owner skipped', async () => {
    const { repo, runs, service } = setup();
    repo.candidates = [agent('a1', 'Alpha'), agent('a2', 'Beta')];
    runs.insertViolation.add('a1');

    const result = await service.confirm(WS);

    // Expected: a1 lost the race (skipped run_active), a2 is queued, no error thrown.
    expect(result.rows.map((r) => `${r.owner_id}:${r.outcome}:${r.reason}`)).toEqual([
      'a1:skipped:run_active',
      'a2:queued:null',
    ]);
  });

  it('prepared total 501 -> 422, no insert called', async () => {
    const { repo, runs, service } = setup();
    repo.candidates = [agent('a1', 'Alpha'), agent('a2', 'Beta')];
    runs.executionsOf = { a1: 300, a2: 201 };

    const err = await service.confirm(WS).catch((e: unknown) => e);

    // Expected: 422 too_many_executions and nothing written (no batch, no run, no items).
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).statusCode).toBe(422);
    expect((err as AppError).code).toBe('too_many_executions');
    expect([repo.insertBatchCalls, runs.created.length, repo.insertItemsCalls]).toEqual([0, 0, 0]);
  });

  it('prepared total exactly 500 is accepted', async () => {
    const { repo, runs, service } = setup();
    repo.candidates = [agent('a1', 'Alpha'), agent('a2', 'Beta')];
    runs.executionsOf = { a1: 300, a2: 200 };

    const result = await service.confirm(WS);

    // Expected: the cap is "more than 500"; 500 passes and the batch stores that total.
    expect(result.rows.every((r) => r.outcome === 'queued')).toBe(true);
    expect(repo.batches[0]!.totalExecutions).toBe(500);
  });

  it('active batch unique violation -> 409 batch_id', async () => {
    const { repo, runs, service } = setup();
    repo.candidates = [agent('a1', 'Alpha')];
    repo.batches.push({ id: 'batch-existing', workspaceId: WS, status: 'active', maxExecutions: 500, totalExecutions: 4, createdAt: NOW, finishedAt: null });
    repo.insertBatchError = uniqueViolation();

    const err = await service.confirm(WS).catch((e: unknown) => e);

    // Expected: 409 batch_active naming the winner batch, and no run was created.
    expect((err as AppError).statusCode).toBe(409);
    expect((err as AppError).code).toBe('batch_active');
    expect((err as AppError).details).toEqual({ batch_id: 'batch-existing' });
    expect(runs.created).toEqual([]);
  });

  it('retries the whole admission on 40001 (max 3)', async () => {
    let calls = 0;
    const { repo, service } = setup({
      runInTx: async (fn) => {
        calls += 1;
        if (calls < 3) throw Object.assign(new Error('could not serialize'), { code: '40001' });
        return fn({} as never);
      },
    });
    repo.candidates = [agent('a1', 'Alpha')];

    const result = await service.confirm(WS);

    // Expected: two serialization failures, the third attempt commits.
    expect(calls).toBe(3);
    expect(result.rows[0]!.outcome).toBe('queued');
  });

  it('typed skips: no host, no cases, missing key', async () => {
    const { repo, service } = setup({ keyCheck: async (p) => p !== 'anthropic' });
    repo.candidates = [
      agent('a1', 'Alpha', { casesActive: 0 }),
      agent('a2', 'Beta', { provider: 'anthropic' }),
      skill('s1', 'NoHost', null),
    ];

    const result = await service.confirm(WS);

    // Expected: each owner gets its own reason, nothing is queued.
    expect(result.rows.map((r) => `${r.owner_id}:${r.reason}`)).toEqual([
      'a1:no_active_cases',
      'a2:missing_api_key',
      's1:no_host_agent',
    ]);
  });

  it('a personal owner without a key does not skip a work owner on the same provider', async () => {
    // keyCheck mimics owners set + only the Anthropic key: personal cases need OpenRouter (no key here), work cases use anthropic.
    const { repo, service } = setup({
      keyCheck: async (_p, ctx) => (ctx?.repos.length ?? 0) > 0,
    });
    repo.candidates = [
      agent('a1', 'Personal', { provider: 'anthropic', model: 'claude-sonnet-5-5' }),
      agent('a2', 'Work', { provider: 'anthropic', model: 'claude-sonnet-5-5' }),
    ];
    repo.sourceRepos = { a2: ['SkillsTown/x'] };

    const result = await service.confirm(WS);

    // Expected: the personal owner is skipped (no OpenRouter key); the work owner is queued with its own key check.
    expect(result.rows.map((r) => `${r.owner_id}:${r.outcome}:${r.reason}`)).toEqual([
      'a1:skipped:missing_api_key',
      'a2:queued:null',
    ]);
  });

  it('zero queued -> batch done, get resolves', async () => {
    const { repo, jobs, service } = setup();
    repo.candidates = [agent('a1', 'Alpha', { casesActive: 0 })];

    const result = await service.confirm(WS);
    const batch = await service.get(WS, result.batch_id);

    // Expected: stored as done at once, items kept, no runner scheduled.
    expect(batch.status).toBe('done');
    expect(batch.active).toBe(false);
    expect(batch.items).toHaveLength(1);
    expect(jobs).toHaveLength(0);
  });
});

describe('EvalBatchService.runBatch', () => {
  async function admitted(candidates: RunAllCandidate[]) {
    const ctx = setup();
    ctx.repo.candidates = candidates;
    const result = await ctx.service.confirm(WS);
    return { ...ctx, batchId: result.batch_id };
  }

  it('runs one at a time, agents then skills, and the batch is done at the end', async () => {
    const { repo, runs, service, batchId } = await admitted([
      skill('s1', 'Skill', 'a1'),
      agent('a2', 'Beta'),
      agent('a1', 'Alpha'),
    ]);
    runs.behaviour['run-a1'] = () => new Promise((r) => setTimeout(r, 3));
    runs.behaviour['run-a2'] = () => new Promise((r) => setTimeout(r, 3));

    await service.runBatch(WS, batchId);

    // Expected: agents by name first, then the skill; never two runs at once.
    expect(runs.executed).toEqual(['run-a1', 'run-a2', 'run-s1']);
    expect(runs.maxInFlight).toBe(1);
    // Expected: the batch ends done.
    expect(repo.batches[0]!.status).toBe('done');
  });

  it('execute that never settles -> run failed batch deadline, next run executes', async () => {
    const { repo, runs, service, batchId } = await admitted([agent('a1', 'Alpha'), agent('a2', 'Beta')]);
    runs.behaviour['run-a1'] = () => new Promise<void>(() => undefined);

    await service.runBatch(WS, batchId);

    // Expected: the stuck run is failed with the deadline message.
    expect(repo.finished).toEqual([{ runId: 'run-a1', patch: { status: 'failed', error: 'batch deadline exceeded' } }]);
    // Expected: the next run still executed and the batch is done.
    expect(runs.executed).toEqual(['run-a1', 'run-a2']);
    expect(repo.batches[0]!.status).toBe('done');
  });

  it('execute that rejects -> run failed, next run executes', async () => {
    const { repo, runs, service, batchId } = await admitted([agent('a1', 'Alpha'), agent('a2', 'Beta')]);
    runs.behaviour['run-a1'] = () => Promise.reject(new Error('boom sk-secret123456'));

    await service.runBatch(WS, batchId);

    // Expected: the run is failed with a redacted message (the key is masked).
    expect(repo.finished).toHaveLength(1);
    expect(repo.finished[0]!.runId).toBe('run-a1');
    expect(repo.finished[0]!.patch.status).toBe('failed');
    expect(repo.finished[0]!.patch.error).toBe('boom ***');
    // Expected: the batch moved on and ended done.
    expect(runs.executed).toEqual(['run-a1', 'run-a2']);
    expect(repo.batches[0]!.status).toBe('done');
  });

  it('stops without touching an interrupted batch', async () => {
    const { repo, runs, service, batchId } = await admitted([agent('a1', 'Alpha'), agent('a2', 'Beta')]);
    repo.batches[0]!.status = 'interrupted';

    await service.runBatch(WS, batchId);

    // Expected: nothing executed, status stays interrupted.
    expect(runs.executed).toEqual([]);
    expect(repo.batches[0]!.status).toBe('interrupted');
  });

  it('schedules the runner only after admission and the scheduled job runs the batch', async () => {
    const { repo, runs, jobs, service } = setup();
    repo.candidates = [agent('a1', 'Alpha')];
    await service.confirm(WS);

    // Expected: one job scheduled, nothing executed until it runs.
    expect(jobs).toHaveLength(1);
    expect(runs.executed).toEqual([]);
    await jobs[0]!();
    expect(runs.executed).toEqual(['run-a1']);
  });
});

describe('EvalBatchService.current / get', () => {
  const row = (id: string, status: BatchRow['status']): BatchRow => ({ id, workspaceId: WS, status, maxExecutions: 500, totalExecutions: 0, createdAt: NOW, finishedAt: null });

  it('current returns latest interrupted when none active', async () => {
    const { repo, service } = setup();
    repo.batches.push(row('b1', 'done'), row('b2', 'interrupted'));

    const current = await service.current(WS);

    // Expected: the newest non-active batch is shown, flagged not active.
    expect(current.map((b) => `${b.batch_id}:${b.status}:${b.active}`)).toEqual(['b2:interrupted:false']);
  });

  it('current prefers the active batch and is empty when there is none', async () => {
    const { repo, service } = setup();

    // Expected: no batch ever -> empty list.
    expect(await service.current(WS)).toEqual([]);
    repo.batches.push(row('b1', 'active'), row('b2', 'done'));
    // Expected: the active one wins over a newer finished one.
    expect((await service.current(WS))[0]!.batch_id).toBe('b1');
  });

  it('get answers 404 for an unknown batch', async () => {
    const { service } = setup();

    // Expected: NotFoundError (404).
    const err = await service.get(WS, 'nope').catch((e: unknown) => e);
    expect((err as AppError).statusCode).toBe(404);
  });
});
