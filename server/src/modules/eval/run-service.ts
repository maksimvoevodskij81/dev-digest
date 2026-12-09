import type { LLMProvider, Provider } from '@devdigest/shared';
import type {
  EvalFrozenConfig,
  EvalRunCreateInput,
  EvalRunSummary,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import type { Container } from '../../platform/container.js';
import type { Db, DbExecutor } from '../../db/client.js';
import type { AgentRow } from '../../db/rows.js';
import {
  AppError,
  ConfigError,
  ConflictError,
  MissingKeyError,
  NotFoundError,
  ValidationError,
} from '../../platform/errors.js';
import { EvalRepository, type OwnerRef, type EvalRunResultInsert } from './repository.js';
import { MAX_EXECUTIONS_PER_RUN, EXECUTION_TIMEOUT_MS } from './constants.js';
import { freezeCases, freezeConfig, promptVersionLabel, toRunSummary, type FrozenCase } from './helpers.js';
import { aggregateRun, type AggregateExecution } from './scoring.js';
import { runExecution } from './executor.js';
import { safeErrorMessage } from './redact.js';

/** Name of the partial unique index that allows one queued/running run per owner. */
export const ACTIVE_RUN_INDEX = 'eval_runs_one_active_per_owner';
export const INTERRUPTED_ERROR = 'interrupted (server restart)';
const MAX_SERIALIZATION_RETRIES = 3;

type RunRepo = Pick<
  EvalRepository,
  | 'ownerName'
  | 'snapshotForRun'
  | 'insertRun'
  | 'activeRunFor'
  | 'getRun'
  | 'setStatus'
  | 'finish'
  | 'insertResults'
  | 'failInterrupted'
>;

/** Minimal pino-compatible logger. Logs carry ids, sizes, counts, metrics, model, cost - never text. */
export interface EvalLogger {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
}

export interface EvalRunServiceDeps {
  repo?: RunRepo;
  /** Runs `fn` in ONE REPEATABLE READ transaction. Default: `container.db.transaction`. */
  runInTx?: <T>(fn: (tx: DbExecutor) => Promise<T>) => Promise<T>;
  /** Schedules the background execution AFTER the start transaction committed. */
  schedule?: (job: () => Promise<void>) => void;
  llm?: (provider: Provider) => Promise<LLMProvider>;
  agents?: Pick<Container['agentsRepo'], 'getById'>;
  logger?: EvalLogger;
  timeoutMs?: number;
}

interface PgErrorInfo {
  code?: string;
  constraint?: string;
  message: string;
}

/** Drizzle wraps driver errors: the pg code / constraint live on `err.cause` (server INSIGHTS 2026-12-02). */
function pgErrorInfo(err: unknown): PgErrorInfo {
  const info: PgErrorInfo = { message: '' };
  let cur: unknown = err;
  for (let i = 0; i < 5 && cur && typeof cur === 'object'; i += 1) {
    const e = cur as { code?: unknown; constraint_name?: unknown; constraint?: unknown; message?: unknown; cause?: unknown };
    if (!info.code && typeof e.code === 'string') info.code = e.code;
    const c = typeof e.constraint_name === 'string' ? e.constraint_name : typeof e.constraint === 'string' ? e.constraint : undefined;
    if (!info.constraint && c) info.constraint = c;
    if (typeof e.message === 'string') info.message += ` ${e.message}`;
    cur = e.cause;
  }
  return info;
}

const isSerializationFailure = (err: unknown): boolean => pgErrorInfo(err).code === '40001';

function isActiveRunViolation(err: unknown): boolean {
  const info = pgErrorInfo(err);
  if (info.code !== '23505') return false;
  return info.constraint === ACTIVE_RUN_INDEX || info.message.includes(ACTIVE_RUN_INDEX);
}

/**
 * Application service: starts an eval run (one snapshot transaction, then background execution)
 * and executes it sequentially with frozen inputs. Writes ONLY eval tables.
 * Single API instance per DB (the reaper assumes it).
 */
export class EvalRunService {
  private repo: RunRepo;
  private runInTx: NonNullable<EvalRunServiceDeps['runInTx']>;
  private schedule: NonNullable<EvalRunServiceDeps['schedule']>;
  private llmFor: NonNullable<EvalRunServiceDeps['llm']>;
  private agents: NonNullable<EvalRunServiceDeps['agents']>;
  private logger: EvalLogger | undefined;
  private timeoutMs: number;

  constructor(
    private container: Container,
    deps: EvalRunServiceDeps = {},
  ) {
    this.repo = deps.repo ?? new EvalRepository(container.db);
    this.runInTx =
      deps.runInTx ??
      (<T>(fn: (tx: DbExecutor) => Promise<T>) =>
        (container.db as Db).transaction((tx) => fn(tx), { isolationLevel: 'repeatable read' }));
    this.schedule =
      deps.schedule ??
      ((job) => {
        setImmediate(() => {
          job().catch((err) => this.logger?.error({ err: safeErrorMessage(err) }, 'eval: background run crashed'));
        });
      });
    this.llmFor = deps.llm ?? ((p) => container.llm(p));
    this.agents = deps.agents ?? container.agentsRepo;
    this.logger = deps.logger;
    this.timeoutMs = deps.timeoutMs ?? EXECUTION_TIMEOUT_MS;
  }

  // ---- start ---------------------------------------------------------------

  async start(workspaceId: string, owner: OwnerRef, input: EvalRunCreateInput = {}): Promise<EvalRunSummary> {
    const ownerName = await this.repo.ownerName(workspaceId, owner);
    if (ownerName === undefined) throw new NotFoundError(owner.kind === 'agent' ? 'Agent not found' : 'Skill not found');

    let hostAgentId: string | undefined;
    if (owner.kind === 'skill') {
      if (!input.host_agent_id) throw new ValidationError('Link this skill to an agent first');
      hostAgentId = input.host_agent_id;
    }

    // Missing key fails before any row or model call (AC-32).
    const agentForKey = await this.agents.getById(workspaceId, owner.kind === 'agent' ? owner.id : hostAgentId!);
    if (!agentForKey) throw new NotFoundError('Agent not found');
    await this.requireKey(agentForKey.provider as Provider);

    let serializationRetries = 0;
    let noWinnerRetried = false;
    for (;;) {
      try {
        const run = await this.runInTx((tx) => this.startInTx(tx, workspaceId, owner, ownerName, input, hostAgentId));
        // Commit is done: only now schedule the background execution.
        this.schedule(() => this.execute(workspaceId, run.id));
        return run.summary;
      } catch (err) {
        if (isSerializationFailure(err) && serializationRetries < MAX_SERIALIZATION_RETRIES) {
          serializationRetries += 1;
          continue;
        }
        if (isActiveRunViolation(err)) {
          const winner = await this.repo.activeRunFor(workspaceId, owner);
          if (winner) {
            throw new ConflictError('A run for this owner is already active', { run_id: winner.id });
          }
          // The winner finished between the failed insert and the lookup: try once more.
          if (!noWinnerRetried) {
            noWinnerRetried = true;
            continue;
          }
          throw new ConflictError('A run for this owner is already active');
        }
        throw err;
      }
    }
  }

  private async requireKey(provider: Provider): Promise<void> {
    try {
      await this.llmFor(provider);
    } catch (err) {
      if (err instanceof ConfigError) {
        throw new MissingKeyError(provider, `No API key for ${provider}. Add it in Settings.`);
      }
      throw err;
    }
  }

  /** Everything inside ONE transaction: lock + snapshot + validation + insert `queued`. */
  private async startInTx(
    tx: DbExecutor,
    ws: string,
    owner: OwnerRef,
    ownerName: string,
    input: EvalRunCreateInput,
    hostAgentId: string | undefined,
  ): Promise<{ id: string; summary: EvalRunSummary }> {
    const caseIds = input.case_ids && input.case_ids.length > 0 ? [...new Set(input.case_ids)] : undefined;
    const snap = await this.repo.snapshotForRun(tx, ws, owner, caseIds, hostAgentId);

    if (caseIds && snap.cases.length !== caseIds.length) {
      throw new ValidationError('Every case must be an active case of this owner');
    }
    if (snap.cases.length === 0) {
      throw new AppError('no_active_cases', 'No active cases to run. Add a case or confirm a draft.', 422);
    }
    const trials = input.trials ?? 1;
    if (snap.cases.length * trials > MAX_EXECUTIONS_PER_RUN) {
      throw new ValidationError(`Too many executions (max ${MAX_EXECUTIONS_PER_RUN} per run)`);
    }

    const agent: AgentRow | undefined = snap.agent;
    if (!agent) throw new NotFoundError('Agent not found');
    if (owner.kind === 'skill') {
      if (!snap.skill) throw new NotFoundError('Skill not found');
      if (!snap.linkedSkills.some((l) => l.skill.id === snap.skill!.id)) {
        throw new ValidationError('Link this skill to an agent first');
      }
    }

    // agentVersion may be missing for agents inserted directly: the agent row is the source.
    const agentVersion = snap.agentVersion?.version ?? agent.version;
    const config = freezeConfig({
      agent: {
        id: agent.id,
        provider: agent.provider,
        model: agent.model,
        systemPrompt: agent.systemPrompt,
        strategy: agent.strategy,
        version: agentVersion,
      },
      // Agent run: the agent's enabled linked skills. Skill run: ONLY the skill under test (AC-60).
      linkedSkills: owner.kind === 'skill' ? [{ skill: snap.skill! }] : snap.linkedSkills,
      skill: owner.kind === 'skill' ? { id: snap.skill!.id, version: snap.skill!.version } : undefined,
    });
    const frozen = freezeCases(snap.cases);
    const version = owner.kind === 'skill' ? snap.skill!.version : agentVersion;

    const row = await this.repo.insertRun(
      {
        workspaceId: ws,
        ownerKind: owner.kind,
        ownerId: owner.id,
        agentId: owner.kind === 'agent' ? owner.id : null,
        skillId: owner.kind === 'skill' ? owner.id : null,
        status: 'queued',
        scope: caseIds ? 'subset' : 'full',
        trials,
        datasetVersion: snap.datasetVersion,
        caseIds: frozen.map((c) => c.id),
        model: config.model,
        provider: config.provider,
        promptVersionLabel: promptVersionLabel(owner.kind, version),
        frozenCases: frozen,
        config,
      },
      tx,
    );
    return { id: row.id, summary: toRunSummary({ ...row, ownerName }) };
  }

  // ---- execute -------------------------------------------------------------

  /** Background execution. Reads ONLY the run row. Never throws. */
  async execute(ws: string, runId: string): Promise<void> {
    const started = Date.now();
    try {
      const run = await this.repo.getRun(ws, runId);
      if (!run || run.status !== 'queued') return;
      await this.repo.setStatus(ws, runId, 'running');

      const config = run.config as EvalFrozenConfig;
      const cases = (run.frozenCases ?? []) as FrozenCase[];
      this.logger?.info(
        { runId, model: config.model, provider: config.provider, cases: cases.length, trials: run.trials },
        'eval: run started',
      );

      let llm: LLMProvider;
      try {
        llm = await this.llmFor(config.provider);
      } catch (err) {
        const msg = err instanceof ConfigError ? `No API key for ${config.provider}. Add it in Settings.` : safeErrorMessage(err);
        await this.repo.finish(ws, runId, { status: 'failed', error: msg, durationMs: Date.now() - started });
        return;
      }

      const executions: AggregateExecution[] = [];
      let errors = 0;
      let firstError: string | null = null;
      for (const c of cases) {
        for (let trial = 1; trial <= run.trials; trial += 1) {
          const rec = await runExecution({ llm, config, case: c, timeoutMs: this.timeoutMs });
          if (rec.error) {
            errors += 1;
            firstError ??= rec.error;
            this.logger?.warn({ runId, caseId: c.id, trial, error: rec.error }, 'eval: execution failed');
          }
          executions.push({ case_id: c.id, score: rec.score, cost_usd: rec.costUsd });
          const row: EvalRunResultInsert = {
            runId,
            caseId: c.id,
            caseName: c.name,
            trial,
            findings: rec.score.findings,
            expectations: rec.score.expectations,
            // Stored as a NUMBER (count of invalid citations), never an array.
            dropped: rec.score.dropped,
            recall: rec.score.recall,
            precision: rec.score.precision,
            groundingPassRate: rec.score.grounding_pass_rate,
            pass: rec.score.pass,
            outcome: rec.error ? 'error' : rec.score.pass ? 'pass' : 'fail',
            costUsd: rec.costUsd,
            durationMs: rec.durationMs,
            error: rec.error,
          };
          await this.repo.insertResults([row]);
        }
      }

      const agg = aggregateRun(executions);
      const status = errors === 0 ? 'done' : errors === executions.length ? 'failed' : 'partial';
      await this.repo.finish(ws, runId, {
        status,
        metrics: agg.metrics,
        costUsd: agg.cost_usd,
        durationMs: Date.now() - started,
        error: status === 'failed' ? firstError : null,
      });
      this.logger?.info(
        { runId, status, metrics: agg.metrics, costUsd: agg.cost_usd, durationMs: Date.now() - started },
        'eval: run finished',
      );
    } catch (err) {
      const msg = safeErrorMessage(err);
      this.logger?.error({ runId, error: msg }, 'eval: run crashed');
      await this.repo
        .finish(ws, runId, { status: 'failed', error: msg, durationMs: Date.now() - started })
        .catch(() => undefined);
    }
  }

  // ---- reaper --------------------------------------------------------------

  /** Boot: queued/running runs cannot survive a restart (AC-33a). Returns the number reaped. */
  async reapInterrupted(): Promise<number> {
    return this.repo.failInterrupted(INTERRUPTED_ERROR);
  }
}
