import type { LLMProvider, Provider } from '@devdigest/shared';
import type {
  EvalArm,
  EvalEstimateQuery,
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
  WorkConfigError,
} from '../../platform/errors.js';
import { NO_REPO_DATA, routeOf, routeOfError, type LlmContext } from '../../platform/llm-routing.js';
import {
  EvalRepository,
  type OwnerRef,
  type EvalRunInsert,
  type EvalRunRow,
  type EvalRunResultInsert,
} from './repository.js';
import { EXECUTION_TIMEOUT_MS, MAX_EXECUTIONS_PER_RUN, BATCH_WAITING_MESSAGE, TOO_MANY_EXECUTIONS } from './constants.js';
import { armsFor, executionsFor, shouldStoreQuote } from './estimate.js';
import { armConfig, buildPairing, type PairedExecution } from './pairing.js';
import {
  evalLlmContext,
  freezeCases,
  freezeConfig,
  promptVersionLabel,
  sourceReposOf,
  toRunSummary,
  type FrozenCase,
} from './helpers.js';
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
  | 'getRunStatus'
  | 'interruptActiveBatches'
> &
  // Optional so stubbed repos without it behave as personal (no source repos).
  Partial<Pick<EvalRepository, 'caseSourceRepos'>>;

/** Quote stored on a run: what the user saw (SA-2) or a fresh estimate. */
export interface RunEstimate {
  cost_usd: number | null;
  duration_ms: number | null;
}

/** Injected at the composition point (routes.ts, T14); the run service never builds it itself. */
export type EvalEstimator = (
  ws: string,
  owner: OwnerRef,
  scope: EvalEstimateQuery,
) => Promise<RunEstimate>;

/**
 * Frozen, validated inputs of one run, ready to insert. Built by `prepareRun` for BOTH the single
 * start and the batch admission, so both freeze, count and validate identically.
 */
export interface PreparedRun {
  /** Insert values without `status`, `batchId` and the estimate columns (set by `createQueued`). */
  values: Omit<EvalRunInsert, 'status' | 'batchId' | 'estimatedCostUsd' | 'estimatedDurationMs'>;
  arms: 1 | 2;
  /** cases x trials x arms of the frozen inputs. */
  executions: number;
  /** Scope the estimator is asked about: the frozen subset (or none for a full run), trials, host. */
  estimateScope: EvalEstimateQuery;
}

export interface CreateQueuedOptions {
  batchId?: string | null;
  /** Already resolved quote; `null` / absent stores nothing. */
  estimate?: RunEstimate | null;
}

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
  llm?: (provider: Provider, ctx?: LlmContext) => Promise<LLMProvider>;
  agents?: Pick<Container['agentsRepo'], 'getById'>;
  logger?: EvalLogger;
  timeoutMs?: number;
  /** Optional quote source (SA-2). Absent -> no estimate is stored unless the caller sends a quote. */
  estimator?: EvalEstimator;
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
  private estimator: EvalEstimator | undefined;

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
    this.llmFor = deps.llm ?? ((p, ctx) => container.llm(p, ctx ?? NO_REPO_DATA));
    this.agents = deps.agents ?? container.agentsRepo;
    this.logger = deps.logger;
    this.timeoutMs = deps.timeoutMs ?? EXECUTION_TIMEOUT_MS;
    this.estimator = deps.estimator;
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
    const caseIds = input.case_ids && input.case_ids.length > 0 ? [...new Set(input.case_ids)] : undefined;
    const sourceRepos = (await this.repo.caseSourceRepos?.(workspaceId, owner, caseIds)) ?? [];
    await this.requireKey(
      agentForKey.provider as Provider,
      sourceRepos.length > 0 ? evalLlmContext(workspaceId, sourceRepos, agentForKey.model) : undefined,
    );

    let serializationRetries = 0;
    let noWinnerRetried = false;
    for (;;) {
      try {
        const run = await this.runInTx((tx) => this.startInTx(tx, workspaceId, owner, ownerName, input));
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
            // A run queued by a Run all batch gets its own message (P-25).
            throw winner.batchId
              ? new ConflictError(BATCH_WAITING_MESSAGE, { run_id: winner.id, batch_id: winner.batchId })
              : new ConflictError('A run for this owner is already active', { run_id: winner.id });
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

  /** A work-route key failure keeps the guard's message (and names the effective provider). */
  private async requireKey(provider: Provider, ctx?: LlmContext): Promise<void> {
    try {
      await (ctx ? this.llmFor(provider, ctx) : this.llmFor(provider));
    } catch (err) {
      if (err instanceof WorkConfigError) {
        throw new MissingKeyError(routeOfError(err)?.provider ?? provider, err.message);
      }
      if (err instanceof ConfigError) {
        throw new MissingKeyError(provider, `No API key for ${provider}. Add it in Settings.`);
      }
      throw err;
    }
  }

  /** Everything inside ONE transaction: snapshot + validation + estimate + insert `queued`. */
  private async startInTx(
    tx: DbExecutor,
    ws: string,
    owner: OwnerRef,
    ownerName: string,
    input: EvalRunCreateInput,
  ): Promise<{ id: string; summary: EvalRunSummary }> {
    const prepared = await this.prepareRun(tx, ws, owner, input);
    const estimate = await this.resolveEstimate(ws, owner, input, prepared);
    const row = await this.createQueued(tx, prepared, { estimate });
    return { id: row.id, summary: toRunSummary({ ...row, ownerName }) };
  }

  /**
   * Snapshot + validation + frozen insert values (no write). Shared by `start` and the batch
   * admission (T13). Throws `NotFoundError`, `ValidationError` or `AppError` (`no_active_cases`,
   * `too_many_executions`); the caller owns the transaction (REPEATABLE READ).
   */
  async prepareRun(
    tx: DbExecutor,
    ws: string,
    owner: OwnerRef,
    input: EvalRunCreateInput = {},
  ): Promise<PreparedRun> {
    let hostAgentId: string | undefined;
    if (owner.kind === 'skill') {
      if (!input.host_agent_id) throw new ValidationError('Link this skill to an agent first');
      hostAgentId = input.host_agent_id;
    }
    const caseIds = input.case_ids && input.case_ids.length > 0 ? [...new Set(input.case_ids)] : undefined;
    const snap = await this.repo.snapshotForRun(tx, ws, owner, caseIds, hostAgentId);

    if (caseIds && snap.cases.length !== caseIds.length) {
      throw new ValidationError('Every case must be an active case of this owner');
    }
    if (snap.cases.length === 0) {
      throw new AppError('no_active_cases', 'No active cases to run. Add a case or confirm a draft.', 422);
    }
    const trials = input.trials ?? 1;
    const arms = armsFor(owner.kind);
    const executions = executionsFor(snap.cases.length, trials, arms);
    if (executions > MAX_EXECUTIONS_PER_RUN) {
      throw new AppError('too_many_executions', TOO_MANY_EXECUTIONS(MAX_EXECUTIONS_PER_RUN, arms), 422);
    }

    const agent: AgentRow | undefined = snap.agent;
    if (!agent) throw new NotFoundError('Agent not found');
    if (owner.kind === 'skill') {
      if (!snap.skill) throw new NotFoundError('Skill not found');
      // A disabled skill can still be evaluated (P-44): the link check ignores `skills.enabled`.
      if (!snap.hostLinksSkill) throw new ValidationError('Link this skill to an agent first');
    }

    // agentVersion may be missing for agents inserted directly: the agent row is the source.
    const agentVersion = snap.agentVersion?.version ?? agent.version;

    // Work profile (AC-16/17/19): the cases' source repos decide the route. No source repo -> personal,
    // nothing is probed and the config stays as before. A key / guard failure keeps its own message.
    const sourceRepos = sourceReposOf(snap.cases);
    let route: Parameters<typeof freezeConfig>[0]['route'];
    if (sourceRepos.length > 0) {
      const probed = await this.llmFor(
        agent.provider as Provider,
        evalLlmContext(ws, sourceRepos, agent.model),
      ).catch((err: unknown) => {
        if (err instanceof WorkConfigError) {
          throw new MissingKeyError(routeOfError(err)?.provider ?? agent.provider, err.message);
        }
        throw err;
      });
      const r = routeOf(probed);
      if (r) {
        route = {
          profile: r.profile,
          provider: r.provider,
          model: r.model,
          remappedFrom: r.remappedFrom,
        };
      }
    }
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
      route,
      sourceRepos,
    });
    const frozen = freezeCases(snap.cases);
    const version = owner.kind === 'skill' ? snap.skill!.version : agentVersion;
    const frozenIds = frozen.map((c) => c.id);

    return {
      arms,
      executions,
      estimateScope: {
        trials,
        ...(caseIds ? { case_ids: frozenIds } : {}),
        ...(hostAgentId ? { host_agent_id: hostAgentId } : {}),
      },
      values: {
        workspaceId: ws,
        ownerKind: owner.kind,
        ownerId: owner.id,
        agentId: owner.kind === 'agent' ? owner.id : null,
        skillId: owner.kind === 'skill' ? owner.id : null,
        scope: caseIds ? 'subset' : 'full',
        trials,
        datasetVersion: snap.datasetVersion,
        caseIds: frozenIds,
        model: config.model,
        provider: config.provider,
        promptVersionLabel: promptVersionLabel(owner.kind, version),
        frozenCases: frozen,
        config,
        arms,
        hostAgentId: owner.kind === 'skill' ? agent.id : null,
        hostAgentName: owner.kind === 'skill' ? (snap.hostAgentName ?? agent.name) : null,
        skillDisabledAtStart: owner.kind === 'skill' ? !snap.skill!.enabled : false,
      },
    };
  }

  /**
   * SA-2: the quote the user saw is stored only when its executions equal the frozen run's;
   * otherwise it is recomputed by the injected estimator. Best effort: no estimator or a failing
   * one -> null (a run is never blocked by its estimate).
   */
  async resolveEstimate(
    ws: string,
    owner: OwnerRef,
    input: EvalRunCreateInput,
    prepared: PreparedRun,
  ): Promise<RunEstimate | null> {
    const quote = input.estimate;
    if (quote && shouldStoreQuote(quote, prepared.executions)) {
      return { cost_usd: quote.cost_usd, duration_ms: quote.duration_ms };
    }
    if (!this.estimator) return null;
    try {
      const e = await this.estimator(ws, owner, prepared.estimateScope);
      return { cost_usd: e.cost_usd, duration_ms: e.duration_ms };
    } catch (err) {
      this.logger?.warn({ owner, error: safeErrorMessage(err) }, 'eval: estimate unavailable');
      return null;
    }
  }

  /** Inserts the prepared run as `queued` (optionally in a batch, with its quote). */
  async createQueued(
    tx: DbExecutor,
    prepared: PreparedRun,
    opts: CreateQueuedOptions = {},
  ): Promise<EvalRunRow> {
    return this.repo.insertRun(
      {
        ...prepared.values,
        status: 'queued',
        batchId: opts.batchId ?? null,
        estimatedCostUsd: opts.estimate?.cost_usd ?? null,
        estimatedDurationMs: opts.estimate?.duration_ms ?? null,
      },
      tx,
    );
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
        // Runs queued before source_repos was frozen: read the repos from the run's cases (fail safe).
        const repos =
          config.source_repos ??
          (await this.repo.caseSourceRepos?.(ws, { kind: run.ownerKind, id: run.ownerId }, run.caseIds as string[])) ??
          [];
        llm =
          repos.length > 0
            ? await this.llmFor(config.provider, evalLlmContext(ws, repos, config.model))
            : await this.llmFor(config.provider);
      } catch (err) {
        // A work-route failure keeps its own message; only a plain missing key is rewritten.
        const msg =
          err instanceof ConfigError && !(err instanceof WorkConfigError)
            ? `No API key for ${config.provider}. Add it in Settings.`
            : safeErrorMessage(err);
        await this.repo.finish(ws, runId, { status: 'failed', error: msg, durationMs: Date.now() - started });
        return;
      }

      const paired = run.arms === 2 && !!config.skill_under_test;
      const arms: (EvalArm | null)[] = paired ? ['with', 'without'] : [null];
      const executions: AggregateExecution[] = [];
      const pairedExecutions: PairedExecution[] = [];
      let errors = 0;
      let firstError: string | null = null;
      for (const c of cases) {
        for (let trial = 1; trial <= run.trials; trial += 1) {
          for (const arm of arms) {
            // A run that was failed from outside (deadline, reaper) stops here without writing.
            const current = await this.repo.getRunStatus(ws, runId);
            if (current !== 'running') {
              this.logger?.warn({ runId, status: current ?? null }, 'eval: run no longer running, stopping');
              return;
            }
            const cfg = arm ? armConfig(config, arm) : config;
            const rec = await runExecution({ llm, config: cfg, case: c, timeoutMs: this.timeoutMs });
            if (rec.error) {
              errors += 1;
              firstError ??= rec.error;
              this.logger?.warn({ runId, caseId: c.id, trial, arm, error: rec.error }, 'eval: execution failed');
            }
            executions.push({ case_id: c.id, score: rec.score, cost_usd: rec.costUsd });
            if (arm) {
              pairedExecutions.push({ case_id: c.id, case_name: c.name, arm, score: rec.score, cost_usd: rec.costUsd });
            }
            const row: EvalRunResultInsert = {
              runId,
              caseId: c.id,
              caseName: c.name,
              trial,
              arm,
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
      }

      // Status over ALL executions (both arms); headline = with arm, cost = both arms (P-37, P-38).
      const status = errors === 0 ? 'done' : errors === executions.length ? 'failed' : 'partial';
      const pairing = paired ? buildPairing(pairedExecutions) : null;
      const agg = pairing ? { metrics: pairing.headline, cost_usd: pairing.cost_usd } : aggregateRun(executions);
      // Terminal-once: false means the run was already failed from outside; nothing is overwritten.
      const wrote = await this.repo.finish(ws, runId, {
        status,
        metrics: agg.metrics,
        costUsd: agg.cost_usd,
        durationMs: Date.now() - started,
        error: status === 'failed' ? firstError : null,
        ...(pairing ? { pairing: pairing.pairing } : {}),
      });
      this.logger?.info(
        { runId, status, wrote, executions: executions.length, metrics: agg.metrics, costUsd: agg.cost_usd, durationMs: Date.now() - started },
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
    const runs = await this.repo.failInterrupted(INTERRUPTED_ERROR);
    // An active batch cannot survive a restart either: its report shows `interrupted`.
    await this.repo.interruptActiveBatches();
    return runs;
  }
}
