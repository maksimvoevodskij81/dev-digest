import PQueue from 'p-queue';
import { MULTI_AGENT_CONCURRENCY } from '@devdigest/shared/contracts/multi-agent.js';
import type { Container } from '../../platform/container.js';
import type { Intent, Provider, Review, RunTrace, UnifiedDiff } from '@devdigest/shared';
import type { ResolvedProjectDoc } from '@devdigest/shared/contracts/project-context.js';
import { reviewPullRequest, countBlockers, renderProjectDoc } from '@devdigest/reviewer-core';
import { RunLogger } from '../../platform/run-logger.js';
import * as schema from '../../db/schema.js';
import type { AgentRow } from '../../db/rows.js';
import type { ReviewRepository, FindingRow, PullRow, ReviewRow } from './repository.js';
import { REVIEW_STRATEGY } from './constants.js';
import { activeSkillSections, routeLogLine, routeRunFields, routeTraceConfig, skillsLogLine, taskLine } from './helpers.js';
import { routeOf, routeOfError } from '../../platform/llm-routing.js';
import type { LlmRoute } from '../work-profile/helpers.js';
import { loadDiff } from './diff-loader.js';
import { IntentService } from '../intent/service.js';
import { foreignRefSubjects, parseReferences } from '../intent/helpers.js';
import { ProjectContextService } from '../project-context/service.js';
import { projectContextLogLine } from '../project-context/helpers.js';

/** Thrown by a run when the user cancels it mid-flight (between map files). */
export class RunCancelledError extends Error {
  constructor() {
    super('Run cancelled');
    this.name = 'RunCancelledError';
  }
}

/** Minimal structured logger (pino-compatible: (obj, msg)) for runtime logs. */
export type Logger = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
  debug: (obj: unknown, msg?: string) => void;
};

// A reduced "Review per file" — same schema as Review (the model returns a small
// Review per file; we merge findings + take the worst verdict / mean score).
export type RunOutcome = {
  review: ReviewRow;
  findings: FindingRow[];
  grounding: string;
  raw: Review;
};

/**
 * Owns the background execution of queued agent runs (extracted from
 * ReviewService; behaviour unchanged). Loads the diff + intent once, then
 * map-reduces each agent, streaming events over the runBus and persisting each
 * review. Per-agent failures are isolated.
 */
export class ReviewRunExecutor {
  constructor(
    private container: Container,
    private repo: ReviewRepository,
    private agents: Container['agentsRepo'],
    // Injectable for tests; callers passing 3 args get the real service.
    private projectContext: Pick<ProjectContextService, 'resolveForAgent'> = new ProjectContextService(container),
  ) {}

  /**
   * Background execution of the queued agent runs (NOT awaited by the route).
   * Loads the diff + intent once, then map-reduces each agent, streaming events
   * over the runBus and persisting each review. Per-agent failures are isolated.
   */
  async executeRuns(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    jobs: { agent: AgentRow; runId: string }[],
    logger?: Logger,
  ): Promise<void> {
    // ONE logger fanned out over every queued run: shared pre-work (diff +
    // intent) is streamed into each target agent's Live Log and persisted into
    // each run's trace. Per-agent work below narrows it to a single run.
    const runLog = new RunLogger(
      this.container.runBus,
      jobs.map((j) => j.runId),
      logger,
      { prId: pull.id },
    );

    // Pre-work failure (e.g. diff load) fails EVERY queued run. The error was
    // already emitted via runLog (fanned out → in each run's buffer); here we
    // mark the rows failed and persist the buffered log so it survives a reload.
    const failAll = async (msg: string) => {
      runLog.info(
        projectContextLogLine({
          attached: 0,
          skipped: 0,
          tokens: 0,
          note: 'not resolved: run failed before agent start',
        }),
      );
      for (const { runId, agent } of jobs) {
        await this.repo
          .completeAgentRun(runId, {
            status: 'failed',
            durationMs: 0,
            tokensIn: 0,
            tokensOut: 0,
            findingsCount: 0,
            grounding: '0/0 passed',
            error: msg,
          })
          .catch(() => undefined);
        await this.repo
          .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed'))
          .catch(() => undefined);
        this.container.runBus.complete(runId);
      }
    };

    let diff: UnifiedDiff;
    try {
      diff = await runLog.step('Loading PR diff', () => loadDiff(this.container, this.repo, workspaceId, pull, repo), {
        kind: 'tool',
      });
      // Agents approve an empty diff, and that reads like a clean review.
      if (diff.files.length === 0) throw new Error('no changed lines found, nothing was reviewed');
    } catch (err) {
      runLog.error(`Failed to load PR diff: ${(err as Error).message}`);
      await failAll(`Failed to load PR diff: ${(err as Error).message}`);
      return;
    }
    runLog.info(`Diff ready — ${diff.files.length} changed file(s); starting ${jobs.length} agent run(s)`);

    // Intent Layer: computed (or read from pr_intent) ONCE for all agents.
    const intent = await this.buildIntent(workspaceId, pull, repo, diff, runLog);

    // Bounded pool: at most MULTI_AGENT_CONCURRENCY agents in flight; the rest stay
    // `queued` (started_at null). Each job catches its own errors, so one failure
    // never rejects the pool.
    const queue = new PQueue({ concurrency: MULTI_AGENT_CONCURRENCY });
    await Promise.all(
      jobs.map(({ agent, runId }) =>
        queue.add(async () => {
          // False = cancelled while queued (the DB row is already final): never call the
          // LLM. A failed started_at write is logged but does not cost the user the run.
          const started = await this.repo.markRunStarted(workspaceId, runId).catch((err: Error) => {
            logger?.error({ runId, err: err.message }, 'review: could not set started_at');
            return true;
          });
          if (!started) {
            this.container.runBus.complete(runId);
            return;
          }
          runLog.forRun(runId, { agent: agent.name }).info('Agent slot acquired');
          const agentStart = Date.now();
          logger?.info(
            { runId, agent: agent.name, provider: agent.provider, model: agent.model, prId: pull.id },
            `review: agent "${agent.name}" started (${agent.provider}/${agent.model})`,
          );
          try {
            const outcome = await this.runOneAgent(workspaceId, pull, repo, diff, agent, runId, runLog, intent);
            logger?.info(
              {
                runId,
                agent: agent.name,
                findings: outcome.findings.length,
                grounding: outcome.grounding,
                durationMs: Date.now() - agentStart,
              },
              `review: agent "${agent.name}" done — ${outcome.findings.length} finding(s)`,
            );
          } catch (err) {
            // runOneAgent already persisted the failure/cancel (status + error +
            // trace) and completed the bus; here we only log at the run level.
            const cancelled = err instanceof RunCancelledError;
            logger?.[cancelled ? 'info' : 'error'](
              { runId, agent: agent.name, err: (err as Error).message, durationMs: Date.now() - agentStart },
              `review: agent "${agent.name}" ${cancelled ? 'cancelled' : 'failed'}`,
            );
          }
        }),
      ),
    );
  }

  /** Execute a single agent's review against a PR, streaming progress. */
  private async runOneAgent(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    diff: UnifiedDiff,
    agent: AgentRow,
    runId: string,
    parentLog: RunLogger,
    intent?: Intent,
  ): Promise<RunOutcome> {
    const start = Date.now();
    // Narrow the fanned-out pre-work logger to THIS run; the shared diff/intent
    // events are already in this run's buffer, so the persisted trace below
    // (built from the buffer) includes them too.
    const runLog = parentLog.forRun(runId, { agent: agent.name });

    runLog.info(`Starting review with agent "${agent.name}" (${agent.provider}/${agent.model})`);

    let resolved: ResolvedProjectDoc[] = [];
    // Effective route once the LLM is resolved (work-profile guard); undefined before.
    let route: LlmRoute | undefined;
    try {
      // Project Context FIRST: every terminal path (done/failed/cancelled) then
      // has its one `project context:` line. Not gated by repo-intel (EC-18).
      resolved = await this.resolveProjectContext(workspaceId, agent, repo, runLog);
      const attached = resolved.filter((d) => d.status === 'attached');

      // Resolve the agent's LLM provider. (container.llm throws if the provider
      // key is missing — caught below and persisted as a failed run.)
      const llm = await runLog.step(
        `Resolving ${agent.provider} provider`,
        () =>
          this.container.llm(agent.provider as Provider, {
            workspaceId,
            repos: [
              {
                owner: repo.owner,
                fullName: repo.fullName ?? `${repo.owner}/${repo.name}`,
                forkParentOwner: repo.forkParentOwner,
                forkSourceOwner: repo.forkSourceOwner ?? null,
                forkCheck: repo.forkCheck,
              },
              // The shared intent summarises foreign refs (maybe work issues); the route must cover them too.
              ...foreignRefSubjects(parseReferences(pull.body, { owner: repo.owner, name: repo.name }), repo.owner),
            ],
            model: agent.model,
            tier: 'review',
          }),
        { kind: 'tool' },
      );
      route = routeOf(llm);
      const effectiveModel = route?.model ?? agent.model;
      if (route) runLog.info(routeLogLine(route, agent));

      // Per-agent repo-intel toggle (Agent editor). When an agent opts out we
      // skip all enrichment entirely so its prompt is identical to the
      // repo-intel-off baseline — independent of the global REPO_INTEL_ENABLED
      // flag, which still gates the facade internally.
      const repoIntelOn = agent.repoIntel !== false;
      if (!repoIntelOn) runLog.info('Repo intel disabled for this agent — skipping context enrichment');

      // T1.3 — callers-in-prompt. Best-effort: when repo-intel is off the facade
      // returns []; we omit the section and behavior is identical to the
      // pre-T1.3 prompt (acceptance #10).
      const callersDigest = repoIntelOn
        ? await this.buildCallersDigest(pull.repoId, diff, runLog)
        : undefined;

      // T3 — repo skeleton + "changed files are top-5%" framing. Both best-
      // effort: when repo-intel is off / unindexed the facade degrades and the
      // prompt is identical to the pre-T3 shape.
      const repoMap = repoIntelOn ? await this.buildRepoMapDigest(pull.repoId, runLog) : undefined;
      const rankNote = repoIntelOn ? await this.buildRankNote(pull.repoId, diff, runLog) : '';

      const task = taskLine(pull) + rankNote;

      // Skills (spec §4.4, R5): linked AND enabled, in link order. The token
      // count is exact (container Tokenizer) and goes to the Live Log only.
      const linked = await this.agents.linkedSkills(agent.id);
      const { active, sections: skills } = activeSkillSections(linked.map((l) => l.skill));
      const skillTokens = skills.length > 0 ? this.container.tokenizer.count(skills.join('\n\n')) : 0;
      runLog.info(skillsLogLine(active, skillTokens));

      // ---- Engine: assemble → single-pass → grounding -----------------------
      // The pure review pipeline lives in @devdigest/reviewer-core (shared with
      // the CI runner). The service owns only I/O: repo-intel context resolution
      // above, and persistence + observability below.
      const outcome = await reviewPullRequest({
        systemPrompt: agent.systemPrompt,
        model: effectiveModel,
        diff,
        llm,
        // Per-agent review strategy (configured in the Agent editor); falls back
        // to the studio default. single-pass = whole diff in one call.
        strategy: agent.strategy ?? REVIEW_STRATEGY,
        // Linked + enabled skill bodies; omitted when none (prompt unchanged).
        ...(skills.length > 0 ? { skills } : {}),
        // T1.3 — pass the callers digest only when we built one. assemblePrompt
        // omits the section when this is empty/undefined.
        ...(callersDigest ? { callers: callersDigest } : {}),
        // T3 — repo skeleton, same omit-when-empty contract.
        ...(repoMap ? { repoMap } : {}),
        // PR author's description/body — untrusted; assemblePrompt wraps +
        // truncates it. Omitted when the PR has no body.
        ...(pull.body ? { prDescription: pull.body } : {}),
        // Intent Layer: omitted when unavailable (prompt unchanged).
        ...(intent ? { intent } : {}),
        // Project Context docs (AC-26/AC-32): omitted when none attached.
        ...(attached.length > 0
          ? { projectDocs: attached.map((d) => ({ path: d.path, text: d.text ?? '' })) }
          : {}),
        task,
        sessionId: `${repo.owner}/${repo.name}#${pull.number}:${agent.name}`,
        onEvent: (e) => runLog.event(e.kind, e.msg, e.data),
        checkCancelled: () => {
          if (this.container.runBus.isCancelled(runId)) throw new RunCancelledError();
        },
      });
      const { tokensIn, tokensOut, costUsd, grounding } = outcome;

      const keptFindings = outcome.review.findings;

      // ---- Persist review + findings ----------------------------------------
      const review = await this.repo.insertReview({
        workspaceId,
        prId: pull.id,
        agentId: agent.id,
        runId,
        kind: 'review',
        verdict: outcome.review.verdict,
        summary: outcome.review.summary,
        score: outcome.review.score,
        model: effectiveModel,
      });
      const findingRows = await this.repo.insertFindings(review.id, keptFindings);
      runLog.result(`Persisted review ${review.id} with ${findingRows.length} finding(s)`);

      // Mark the commit this review ran against so the PR list can tell
      // reviewed / needs-review (head moved) / stale apart.
      await this.repo.markReviewed(pull.id, pull.headSha);

      const durationMs = Date.now() - start;

      // Deterministic blocker count (severity ≥ the agent's gate) — the signal
      // the timeline colors on, NOT the model's self-reported verdict.
      const blockers = countBlockers(keptFindings, agent.ciFailOn);

      // ---- Observability: agent_runs + ONE run_traces document --------------
      await this.repo.completeAgentRun(runId, {
        status: 'done',
        durationMs,
        tokensIn,
        tokensOut,
        costUsd,
        findingsCount: findingRows.length,
        grounding,
        score: outcome.review.score,
        blockers,
        error: null,
        ...(route ? routeRunFields(route) : {}),
      });

      const trace: RunTrace = {
        config: {
          agent: agent.name,
          version: String(agent.version),
          ...routeTraceConfig(agent, route),
          pr: pull.number,
          source: 'local',
        },
        stats: {
          duration_ms: durationMs,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          findings: findingRows.length,
          grounding,
        },
        prompt_assembly: outcome.assembly,
        tool_calls: outcome.chunks.map((c) => ({
          tool: 'review_file',
          args: c.label,
          meta: outcome.mode,
          ms: Math.round(durationMs / Math.max(outcome.chunks.length, 1)),
        })),
        raw_output: outcome.raw,
        memory_pulled: [],
        ...this.projectTraceFields(resolved),
        // Persisted log = the run's FULL event buffer (incl. shared pre-work:
        // diff load + intent), not just events recorded inside this method.
        log: runLog.logFor(runId),
      };
      runLog.info('Run complete; trace persisted');
      await this.repo.saveRunTrace(runId, trace);
      this.container.runBus.complete(runId);

      return { review, findings: findingRows, grounding, raw: outcome.review };
    } catch (err) {
      // Failure/cancel: persist status + the error text + the log-so-far so the
      // run (and WHY it failed) is visible on the UI after a reload.
      const cancelled = err instanceof RunCancelledError;
      const status = cancelled ? 'cancelled' : 'failed';
      const msg = cancelled ? 'Cancelled by user' : (err as Error).message;
      const failRoute = route ?? routeOfError(err);
      runLog.error(cancelled ? 'Run cancelled by user' : `Run failed: ${msg}`);
      await this.repo
        .completeAgentRun(runId, {
          status,
          durationMs: Date.now() - start,
          tokensIn: 0,
          tokensOut: 0,
          findingsCount: 0,
          grounding: '0/0 passed',
          error: msg,
          ...(failRoute ? routeRunFields(failRoute) : {}),
        })
        .catch(() => undefined);
      await this.repo
        .saveRunTrace(
          runId,
          this.traceFromBuffer(runId, pull, agent, '0/0 passed', Date.now() - start, resolved, failRoute),
        )
        .catch(() => undefined);
      this.container.runBus.complete(runId);
      throw err;
    }
  }

  /**
   * Best-effort Project Context resolve: never fails the run. Writes exactly ONE
   * `project context:` Live Log line (with a failure note when the resolver threw).
   */
  private async resolveProjectContext(
    workspaceId: string,
    agent: AgentRow,
    repo: typeof schema.repos.$inferSelect,
    runLog: RunLogger,
  ): Promise<ResolvedProjectDoc[]> {
    try {
      const docs = await this.projectContext.resolveForAgent(workspaceId, agent.id, {
        id: repo.id,
        clonePath: repo.clonePath,
      });
      const attached = docs.filter((d) => d.status === 'attached');
      runLog.info(
        projectContextLogLine({
          attached: attached.length,
          skipped: docs.length - attached.length,
          tokens: attached.reduce((n, d) => n + d.tokens, 0),
        }),
      );
      return docs;
    } catch (err) {
      runLog.info(
        projectContextLogLine({
          attached: 0,
          skipped: 0,
          tokens: 0,
          note: `not resolved: ${err instanceof Error ? err.message : String(err)}`,
        }),
      );
      return [];
    }
  }

  /**
   * Trace fields for Project Context. Attached text = the EXACT block the prompt
   * got (same reviewer-core renderer), so trace and prompt cannot drift.
   */
  private projectTraceFields(resolved: ResolvedProjectDoc[]): Pick<RunTrace, 'specs_read' | 'project_context'> {
    return {
      specs_read: resolved.filter((d) => d.status === 'attached').map((d) => d.path),
      project_context: resolved.map((d) =>
        d.status === 'attached' ? { ...d, text: renderProjectDoc(d.path, d.text ?? '') } : d,
      ),
    };
  }

  /**
   * Best-effort intent for the run: any failure is logged and the run continues
   * without intent. IntentService log lines land in every run's Live Log.
   */
  private async buildIntent(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<Intent | undefined> {
    try {
      const log = {
        info: (obj: unknown, msg?: string) => runLog.info(msg ?? String(obj)),
        warn: (obj: unknown, msg?: string) => runLog.info(msg ?? String(obj)),
      };
      return await new IntentService(this.container, this.repo).ensureForRun(workspaceId, pull, repo, diff, log);
    } catch (err) {
      runLog.info(`intent: skipped — ${err instanceof Error ? err.message : String(err)}`);
      return undefined;
    }
  }

  /**
   * Build a compact "Callers of changed symbols" digest for the prompt.
   *
   * Returns `undefined` when nothing should be added (flag off, no callers
   * found, or repo-intel errors) — `reviewPullRequest` omits the section in
   * that case (acceptance #10: flag off → identical prompt).
   *
   * Compact format: one bullet per caller, grouped by file. Trimmed (limit 10
   * rows per `getCallerSignatures` call) so the section stays under ~600
   * tokens even on heavy PRs.
   */
  private async buildCallersDigest(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return undefined;
    let rows;
    try {
      rows = await this.container.repoIntel.getCallerSignatures(repoId, changedFiles, 10);
    } catch (err) {
      // Never let an enrichment break the run — surface only as a Live Log info.
      runLog.info(`callers digest: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
    if (rows.length === 0) return undefined;

    const byFile = new Map<string, string[]>();
    for (const r of rows) {
      const lines = byFile.get(r.file) ?? [];
      lines.push(`- \`${r.symbol}\` — ${r.signature}`);
      byFile.set(r.file, lines);
    }
    const out: string[] = [];
    for (const [file, lines] of byFile) {
      out.push(`### ${file}`);
      out.push(...lines);
    }
    runLog.info(`callers digest: ${rows.length} caller signature(s) attached`);
    return out.join('\n');
  }

  /**
   * T3 — fetch the cached repo skeleton for the prompt's `## Repo skeleton`
   * slot. Returns `undefined` when repo-intel is off / the repo isn't indexed
   * (the facade degrades), so the prompt stays identical to the pre-T3 shape.
   */
  private async buildRepoMapDigest(
    repoId: string,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    try {
      const map = await this.container.repoIntel.getRepoMap(repoId);
      if (map.degraded || map.text.trim().length === 0) return undefined;
      runLog.info(`repo map: ${map.tokens} token(s) attached (cached=${map.cached})`);
      return map.text;
    } catch (err) {
      runLog.info(`repo map: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
  }

  /**
   * T3 — a one-line "N of M changed files are in the top 5% most-depended-on"
   * note appended to the task framing, so the model prioritises hot core files.
   * Empty string when repo-intel is off / no changed file is hot.
   */
  private async buildRankNote(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return '';
    try {
      const ranks = await this.container.repoIntel.getFileRank(repoId, changedFiles);
      if (ranks.length === 0) return '';
      const hot = ranks.filter((r) => r.percentile >= 95);
      if (hot.length === 0) return '';
      runLog.info(`file rank: ${hot.length}/${changedFiles.length} changed file(s) in top 5%`);
      return `\n\n${hot.length} of ${changedFiles.length} changed file(s) are in the top 5% most-depended-on (high blast risk) — prioritise their correctness.`;
    } catch {
      return '';
    }
  }

  /**
   * A minimal RunTrace whose `log` is the run's full SSE buffer — persisted on
   * failure/cancel (and pre-work failures) so the events (and WHY it failed)
   * survive a reload, not just the in-memory stream.
   */
  private traceFromBuffer(
    runId: string,
    pull: PullRow,
    agent: AgentRow,
    grounding: string,
    durationMs = 0,
    resolved?: ResolvedProjectDoc[],
    route?: LlmRoute,
  ): RunTrace {
    return {
      config: {
        agent: agent.name,
        version: String(agent.version),
        ...routeTraceConfig(agent, route),
        pr: pull.number,
        source: 'local',
      },
      stats: { duration_ms: durationMs, tokens_in: 0, tokens_out: 0, findings: 0, grounding },
      prompt_assembly: { system: agent.systemPrompt, skills: null, memory: null, specs: null, user: '' },
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      ...(resolved ? this.projectTraceFields(resolved) : { specs_read: [] }),
      log: this.container.runBus.buffer(runId).map((e) => ({ t: e.t, kind: e.kind, msg: e.msg })),
    };
  }
}
