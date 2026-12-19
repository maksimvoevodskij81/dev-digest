import type { Intent, StructuredAttempt } from '@devdigest/shared';
import type { BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';
import { BriefModelOutput, type PrBriefResponse } from '@devdigest/shared/contracts/brief-api.js';
import type { CachedBrief } from '@devdigest/shared/contracts/brief-api.js';
import type { ResolvedProjectDoc } from '@devdigest/shared/contracts/project-context.js';
import type { Container } from '../../platform/container.js';
import { AppError, ConfigError, ExternalServiceError, NotFoundError, ValidationError, WorkConfigError, WorkProfileViolationError } from '../../platform/errors.js';
import { routeOf, routeOfError, type LlmRoute } from '../../platform/llm-routing.js';
import type { PullRow } from '../../db/rows.js';
import { MAX_ISSUE_BODY_CHARS } from '../intent/constants.js';
import { BlastService } from '../blast/service.js';
import { ProjectContextService } from '../project-context/service.js';
import type { ReviewRepository } from '../reviews/repository.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import {
  BRIEF_BUDGET_TOKENS,
  BRIEF_DEADLINE_MS,
  BRIEF_MAX_OUTPUT_TOKENS,
  BRIEF_MAX_RETRIES,
  BRIEF_PROMPT_BUDGET,
  LOG_PREFIX,
  NO_FILES_MESSAGE,
} from './constants.js';
import { blastFact, buildFileFacts, buildGroundingIndex, firstLinkedIssueRef, type LinkedIssueRef, missingSources } from './facts.js';
import { groundBrief } from './grounding.js';
import {
  assembleBrief,
  attemptLogLine,
  briefLogLine,
  buildMeta,
  parseCached,
  specsUsed,
  summarizeAttempts,
  toResponse,
} from './helpers.js';
import { BriefBudgetError } from './paths.js';
import { buildBriefPrompt, countMessages } from './prompt.js';
import { BriefRepository } from './repository.js';
import { collectBriefSpecs, type ProjectDocsResolver } from './specs.js';
import type { BriefBlastFact, BriefFacts, BriefLinkedIssue, BriefLog } from './types.js';

/** pino-compatible logger subset. */
export interface BriefServiceLog {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
}

const NOOP_LOG: BriefServiceLog = { info: () => undefined, warn: () => undefined };

export interface BriefDeps {
  briefRepo: Pick<BriefRepository, 'getCached' | 'upsert'>;
  reviewRepo: Pick<ReviewRepository, 'getPull' | 'getPrFiles' | 'getRepo' | 'getIntent'>;
  blast: { get(ws: string, prId: string, log?: { info(obj: unknown, msg?: string): void }): Promise<BlastRadiusResponse> };
  resolver: ProjectDocsResolver;
  agents: (ws: string) => Promise<{ id: string; name: string }[]>;
  resolveModel: (ws: string) => Promise<{ provider: 'openai' | 'anthropic' | 'openrouter'; model: string }>;
  now: () => Date;
}

/** Brief generations in flight, keyed by PR id: concurrent POSTs share one model call (AC-46). */
const inFlight = new Map<string, Promise<PrBriefResponse>>();

/** Test hook: clear the module-level in-flight map. */
export function resetBriefInFlight(): void {
  inFlight.clear();
}

const errMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/**
 * PR Why + Risk Brief use cases. `get` only reads the cache (never the model, GitHub or the index).
 * `generate` = authorize -> share one in-flight promise -> head snapshot -> facts (best-effort) ->
 * budgeted prompt -> ONE completeStructured call (validation-only repair policy) -> ground -> cache.
 */
export class BriefService {
  private deps: BriefDeps;

  constructor(
    private container: Container,
    deps: Partial<BriefDeps> = {},
  ) {
    this.deps = {
      briefRepo: deps.briefRepo ?? new BriefRepository(container.db),
      reviewRepo: deps.reviewRepo ?? container.reviewRepo,
      blast: deps.blast ?? new BlastService(container),
      resolver: deps.resolver ?? new ProjectContextService(container),
      agents: deps.agents ?? ((ws) => container.agentsRepo.listEnabled(ws)),
      resolveModel: deps.resolveModel ?? ((ws) => resolveFeatureModel(container, ws, 'risk_brief')),
      now: deps.now ?? (() => new Date()),
    };
  }

  /** GET: cache + SHA comparison only (AC-20, AC-21, AC-25). */
  async get(ws: string, prId: string, log: BriefServiceLog = NOOP_LOG): Promise<PrBriefResponse> {
    const pull = await this.deps.reviewRepo.getPull(ws, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const raw = await this.deps.briefRepo.getCached(ws, pull.id);
    let cached: CachedBrief | null = null;
    if (raw !== undefined) {
      cached = parseCached(raw);
      if (!cached) log.warn({ prId: pull.id }, `${LOG_PREFIX}: cached brief does not match the contract, ignored`);
    }
    return toResponse(pull.id, pull.headSha, cached);
  }

  /** POST: generate (or join the running generation of) the brief. */
  async generate(ws: string, prId: string, log: BriefServiceLog = NOOP_LOG): Promise<PrBriefResponse> {
    const pull = await this.deps.reviewRepo.getPull(ws, prId);
    if (!pull) throw new NotFoundError('Pull request not found'); // AC-26
    // AC-46: check + set in the same tick as the authorization result, no await in between.
    const existing = inFlight.get(pull.id);
    if (existing) return existing;
    const p = this.run(ws, pull, log).finally(() => {
      inFlight.delete(pull.id);
    });
    inFlight.set(pull.id, p);
    return p;
  }

  private async run(ws: string, authorized: PullRow, log: BriefServiceLog): Promise<PrBriefResponse> {
    const attempts: StructuredAttempt[] = [];
    const st = {
      headSha: authorized.headSha,
      provider: '',
      model: '',
      inputTokens: 0,
      maxRequestTokens: 0,
      costUsd: null as number | null,
      truncated: [] as string[],
      missing: [] as BriefLog['missing'],
      dropped: { risk_file_refs: 0, risks: 0, review_focus: 0 },
    };
    let route: LlmRoute | undefined;
    let ok = false;
    let failure: string | undefined;
    try {
      // 3. Head snapshot: files, then re-read the head; on a change take the new head + re-read files once.
      let pull = authorized;
      let files = await this.deps.reviewRepo.getPrFiles(pull.id);
      const reread = await this.deps.reviewRepo.getPull(ws, pull.id);
      if (reread && reread.headSha !== pull.headSha) {
        pull = reread;
        files = await this.deps.reviewRepo.getPrFiles(pull.id);
      }
      st.headSha = pull.headSha;
      if (files.length === 0) throw new ValidationError(NO_FILES_MESSAGE); // AC-47

      // 4. Model + provider (AC-29, AC-45).
      const choice = await this.deps.resolveModel(ws);
      st.provider = choice.provider;
      st.model = choice.model;
      // The repo is loaded first: its owner decides the route (work profile).
      const repoRow = await this.deps.reviewRepo.getRepo(pull.repoId);
      if (!repoRow) throw new NotFoundError('Repository not found');
      // The linked issue may live in another repo: its owner joins the route context (work wins).
      const issueRef = firstLinkedIssueRef(pull.body, { owner: repoRow.owner, name: repoRow.name });
      const foreign =
        issueRef && issueRef.owner.toLowerCase() !== repoRow.owner.toLowerCase()
          ? [
              {
                owner: issueRef.owner,
                fullName: `${issueRef.owner}/${issueRef.name}`,
                forkParentOwner: null,
                // Unknown for a foreign repo: owner match is the only signal we have.
                forkCheck: 'not_fork' as const,
              },
            ]
          : [];
      let llm;
      try {
        llm = await this.container.llm(choice.provider, {
          workspaceId: ws,
          repos: [
            {
              owner: repoRow.owner,
              fullName: `${repoRow.owner}/${repoRow.name}`,
              forkParentOwner: repoRow.forkParentOwner ?? null,
              forkCheck: repoRow.forkCheck,
            },
            ...foreign,
          ],
          model: choice.model,
          tier: 'cheap',
        });
      } catch (e) {
        route = routeOfError(e);
        // Work-profile errors carry their own message; only a plain missing key is rewritten.
        if (e instanceof ConfigError && !(e instanceof WorkConfigError) && !(e instanceof WorkProfileViolationError)) {
          throw new ConfigError(`No API key for ${choice.provider} (Risk Brief model). Add it in Settings.`);
        }
        throw e;
      }
      route = routeOf(llm);
      if (route) {
        st.provider = route.provider;
        st.model = route.model;
      }

      // 5. Facts, each best-effort.
      const fileFacts = buildFileFacts(files);
      const intent = await this.safe<Intent | null>(
        async () => (await this.deps.reviewRepo.getIntent(pull.id)) ?? null,
        null,
        log,
        'intent',
      );
      const blastResp = await this.safe<BlastRadiusResponse | null>(
        () => this.deps.blast.get(ws, pull.id, log),
        null,
        log,
        'blast',
      );
      const blast: BriefBlastFact | null = blastFact(blastResp);
      const usableBlast = blast ? blastResp : null;
      const linkedIssue = await this.fetchLinkedIssue(issueRef, log);
      const specs = await this.collectSpecs(ws, repoRow, log);
      const attached = specs.filter((d) => d.status === 'attached' && d.text !== null);
      const description = pull.body ?? null;

      const facts: BriefFacts = {
        title: pull.title,
        description,
        linkedIssue,
        intent,
        blast,
        files: fileFacts,
        specs: attached.map((d) => ({ path: d.path, text: d.text ?? '', tokens: d.tokens })),
        resolvedSpecs: specs,
        missing: [],
      };
      facts.missing = missingSources({
        intent,
        blast,
        specsCount: attached.length,
        linkedIssue,
        description,
      });
      st.missing = facts.missing;

      // 6. Prompt within the budget; irreducible facts -> 422 with no provider call (AC-32, AC-33).
      const tokenizer = this.container.tokenizer;
      const count = (s: string): number => tokenizer.count(s);
      let prompt;
      try {
        prompt = buildBriefPrompt(facts, count, BRIEF_PROMPT_BUDGET);
      } catch (e) {
        if (e instanceof BriefBudgetError) throw new ValidationError(e.message);
        throw e;
      }
      st.inputTokens = prompt.inputTokens;
      st.truncated = prompt.truncated;

      // 7. ONE call with the validation-only repair policy.
      const maxAttempts = BRIEF_MAX_RETRIES + 1;
      let budgetRefused = false;
      let result;
      try {
        result = await llm.completeStructured({
          model: route?.model ?? choice.model,
          schema: BriefModelOutput,
          schemaName: 'BriefModelOutput',
          messages: prompt.messages,
          maxTokens: BRIEF_MAX_OUTPUT_TOKENS,
          maxRetries: BRIEF_MAX_RETRIES,
          policy: {
            transportRetries: 0,
            deadlineMs: BRIEF_DEADLINE_MS,
            beforeRequest: (messages) => {
              const n = countMessages(messages, count);
              if (n > st.maxRequestTokens) st.maxRequestTokens = n;
              if (n > BRIEF_BUDGET_TOKENS) {
                budgetRefused = true;
                throw new BriefBudgetError(`Brief request of ${n} tokens would pass ${BRIEF_BUDGET_TOKENS}`);
              }
            },
            onAttempt: (a) => {
              attempts.push(a);
              const line = attemptLogLine(a, maxAttempts);
              log.info(line.obj, line.msg);
            },
          },
        });
      } catch (e) {
        throw this.mapCallError(e, budgetRefused, attempts);
      }
      st.costUsd = result.costUsd;

      // 8. Ground + store (only on success; a failure keeps the previous cache).
      const grounded = groundBrief(result.data, buildGroundingIndex(fileFacts, usableBlast));
      st.dropped = grounded.dropped;
      const summary = summarizeAttempts(attempts);
      const meta = buildMeta({
        headSha: pull.headSha,
        generatedAt: this.deps.now().toISOString(),
        provider: route?.provider ?? choice.provider,
        model: route?.model ?? choice.model,
        profile: route?.profile ?? 'personal',
        remappedFrom: route?.remappedFrom ?? null,
        attempts: summary.attempts || result.attempts,
        inputTokens: prompt.inputTokens,
        missing: facts.missing,
        blastReason: blastResp?.reason ?? null,
        blastPartial: blast?.partial ?? false,
        specsUsed: specsUsed(specs, prompt.droppedSpecPaths),
        truncated: prompt.truncated,
        dropped: grounded.dropped,
      });
      const cached: CachedBrief = { brief: assembleBrief(intent, usableBlast, grounded), meta };
      await this.deps.briefRepo.upsert(pull.id, cached);
      ok = true;

      // 9. Re-read the head for the response (a push during the call -> stale).
      const fresh = await this.deps.reviewRepo.getPull(ws, pull.id);
      return toResponse(pull.id, fresh?.headSha ?? pull.headSha, cached);
    } catch (e) {
      failure = errMessage(e);
      throw e;
    } finally {
      // 10. Exactly one summary line, with the real attempts and tokens.
      const sum = summarizeAttempts(attempts);
      const line = briefLogLine({
        prId: authorized.id,
        headSha: st.headSha,
        provider: st.provider,
        model: st.model,
        attempts: sum.attempts,
        inputTokens: st.inputTokens,
        maxRequestTokens: st.maxRequestTokens,
        tokensIn: sum.tokensIn,
        tokensOut: sum.tokensOut,
        costUsd: st.costUsd,
        truncated: st.truncated,
        missing: st.missing,
        dropped: st.dropped,
        ok,
        ...(ok || failure === undefined ? {} : { error: failure }),
      });
      if (ok) log.info(line.obj, line.msg);
      else log.warn(line.obj, line.msg);
    }
  }

  private mapCallError(e: unknown, budgetRefused: boolean, attempts: StructuredAttempt[]): Error {
    const sum = summarizeAttempts(attempts);
    if (budgetRefused) {
      if (sum.attempts === 0) return new ValidationError(errMessage(e)); // nothing was sent
      return new ExternalServiceError(`The model returned an invalid brief after ${sum.attempts} attempts`);
    }
    if (e instanceof ConfigError) return e;
    if (sum.lastOutcome === 'invalid') {
      return new ExternalServiceError(`The model returned an invalid brief after ${sum.attempts} attempts`);
    }
    if (e instanceof AppError && sum.attempts === 0 && /schema validation/i.test(e.message)) {
      return new ExternalServiceError('The model returned an invalid brief after 0 attempts');
    }
    return new ExternalServiceError(`Brief generation failed: ${errMessage(e)}`);
  }

  private async safe<T>(fn: () => Promise<T>, fallback: T, log: BriefServiceLog, what: string): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      log.warn({ error: errMessage(e) }, `${LOG_PREFIX}: ${what} unavailable, continuing without it`);
      return fallback;
    }
  }

  /** AC-38 / D11: first linked issue by position; the body is capped. Any failure = no linked issue. */
  private async fetchLinkedIssue(
    ref: LinkedIssueRef | null,
    log: BriefServiceLog,
  ): Promise<BriefLinkedIssue | null> {
    if (!ref) return null;
    return this.safe<BriefLinkedIssue | null>(
      async () => {
        const github = await this.container.github(ref.owner);
        const issue = await github.getIssue({ owner: ref.owner, name: ref.name }, ref.number);
        return {
          number: issue.number,
          title: issue.title,
          body: (issue.body ?? '').slice(0, MAX_ISSUE_BODY_CHARS),
        };
      },
      null,
      log,
      'linked issue',
    );
  }

  /** AC-34, AC-35: all enabled agents' documents, unbudgeted; a failure = no specs. */
  private async collectSpecs(
    ws: string,
    repoRow: { id: string; clonePath: string | null },
    log: BriefServiceLog,
  ): Promise<ResolvedProjectDoc[]> {
    const agents = await this.safe(() => this.deps.agents(ws), [], log, 'agents');
    if (agents.length === 0) return [];
    const res = await collectBriefSpecs({
      ws,
      repo: { id: repoRow.id, clonePath: repoRow.clonePath },
      agents: agents.map((a) => ({ id: a.id, name: a.name })),
      resolver: this.deps.resolver,
      log,
    });
    return res.docs;
  }
}
