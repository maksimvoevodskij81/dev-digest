import type { GitHubClient, Intent, PrIntentRecord, UnifiedDiff } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { routeOf } from '../../platform/llm-routing.js';
import type * as schema from '../../db/schema.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { loadDiff } from '../reviews/diff-loader.js';
import { ReviewRepository, type PullRow } from '../reviews/repository.js';
import { classifyIntent } from './classifier.js';
import { parseReferences, savingsLogLine, toIntentRecord, type ParsedRef } from './helpers.js';
import { resolveReferences, type IntentLog } from './references.js';

type RepoRow = typeof schema.repos.$inferSelect;

/** Repo subjects of github refs that point outside the PR owner (deduped by owner/name). */
function foreignRefSubjects(parsed: ParsedRef[], prOwner: string) {
  const seen = new Set<string>();
  const out: { owner: string; fullName: string; forkParentOwner: null; forkCheck: 'not_fork' }[] = [];
  for (const r of parsed) {
    if (r.kind !== 'github' || r.owner.toLowerCase() === prOwner.toLowerCase()) continue;
    const fullName = `${r.owner}/${r.name}`;
    if (seen.has(fullName.toLowerCase())) continue;
    seen.add(fullName.toLowerCase());
    out.push({ owner: r.owner, fullName, forkParentOwner: null, forkCheck: 'not_fork' });
  }
  return out;
}

/** In-flight computations keyed by PR id: concurrent callers share one LLM call. */
const inFlight = new Map<string, Promise<Intent>>();

/**
 * Intent Layer use cases. Compute = load diff -> parse + resolve references (best-effort) ->
 * one cheap-model call (hunk headers only) -> log token savings -> store in `pr_intent`.
 * Reference errors never propagate; LLM/config errors do (the caller decides how to degrade).
 */
export class IntentService {
  private repo: ReviewRepository;

  constructor(
    private container: Container,
    repo?: ReviewRepository,
  ) {
    this.repo = repo ?? container.reviewRepo;
  }

  async getOrCompute(workspaceId: string, prId: string, log?: IntentLog): Promise<PrIntentRecord> {
    const pull = await this.requirePull(workspaceId, prId);
    const stored = await this.repo.getIntent(pull.id);
    if (stored) return toIntentRecord(pull.id, stored);
    return toIntentRecord(pull.id, await this.compute(workspaceId, pull, undefined, undefined, log));
  }

  async recompute(workspaceId: string, prId: string, log?: IntentLog): Promise<PrIntentRecord> {
    const pull = await this.requirePull(workspaceId, prId);
    return toIntentRecord(pull.id, await this.compute(workspaceId, pull, undefined, undefined, log));
  }

  /** Review-run entry: stored intent, else compute with the already-loaded diff. */
  async ensureForRun(
    workspaceId: string,
    pull: PullRow,
    repoRow: RepoRow,
    diff: UnifiedDiff,
    log?: IntentLog,
  ): Promise<Intent> {
    const stored = await this.repo.getIntent(pull.id);
    if (stored) return stored;
    return this.compute(workspaceId, pull, repoRow, diff, log);
  }

  private async requirePull(workspaceId: string, prId: string): Promise<PullRow> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  private compute(
    workspaceId: string,
    pull: PullRow,
    repoRow: RepoRow | undefined,
    diff: UnifiedDiff | undefined,
    log?: IntentLog,
  ): Promise<Intent> {
    const existing = inFlight.get(pull.id);
    if (existing) return existing;
    const p = this.doCompute(workspaceId, pull, repoRow, diff, log).finally(() => {
      inFlight.delete(pull.id);
    });
    inFlight.set(pull.id, p);
    return p;
  }

  private async doCompute(
    workspaceId: string,
    pull: PullRow,
    repoRowIn: RepoRow | undefined,
    diffIn: UnifiedDiff | undefined,
    log?: IntentLog,
  ): Promise<Intent> {
    const repoRow = repoRowIn ?? (await this.repo.getRepo(pull.repoId));
    if (!repoRow) throw new NotFoundError('Repository not found');
    const repoRef = { owner: repoRow.owner, name: repoRow.name };
    const diff = diffIn ?? (await loadDiff(this.container, this.repo, workspaceId, pull, repoRow));

    const parsed = parseReferences(pull.body, repoRef);
    const github = await this.container.github(repoRow.owner).catch(() => null);
    // Each ref is fetched with the token of ITS owner (a work issue must never use the personal token, and vice versa).
    const clients = new Map<string, Promise<GitHubClient | null>>();
    const githubFor = (owner: string): Promise<GitHubClient | null> => {
      if (owner.toLowerCase() === repoRow.owner.toLowerCase()) return Promise.resolve(github);
      const key = owner.toLowerCase();
      let c = clients.get(key);
      if (!c) {
        c = this.container.github(owner).catch(() => null);
        clients.set(key, c);
      }
      return c;
    };
    const webFetch = this.container.config.externalFetchEnabled ? this.container.webFetch : null;
    const { refs } = await resolveReferences(parsed, {
      repo: repoRef,
      git: this.container.git,
      github,
      githubFor,
      webFetch,
      ...(log ? { log } : {}),
    });

    const choice = await resolveFeatureModel(this.container, workspaceId, 'review_intent');
    // Intent is a cheap-tier call; a work repo remaps it to the work cheap model (AC-14).
    const llm = await this.container.llm(choice.provider, {
      workspaceId,
      repos: [
        {
          owner: repoRow.owner,
          fullName: repoRow.fullName,
          forkParentOwner: repoRow.forkParentOwner,
          forkCheck: repoRow.forkCheck,
        },
        // Foreign refs send their content to this model too: their owners can make the route work.
        ...foreignRefSubjects(parsed, repoRow.owner),
      ],
      model: choice.model,
      tier: 'cheap',
    });
    const route = routeOf(llm);
    // Work route, or a personal route remapped to OpenRouter (AC-29): one profile line. No remap -> silent.
    if (route && (route.profile === 'work' || route.remappedFrom)) {
      const from = route.remappedFrom
        ? ` (configured ${route.remappedFrom.provider}/${route.remappedFrom.model})`
        : '';
      log?.info(
        { profile: route.profile, provider: route.provider, model: route.model },
        `intent: profile ${route.profile} - ${route.provider}/${route.model}${from}`,
      );
    }
    const tokenizer = this.container.tokenizer;
    const { intent, savings } = await classifyIntent({
      title: pull.title,
      body: pull.body,
      references: refs,
      diff,
      llm,
      model: route?.model ?? choice.model,
      countTokens: (s) => tokenizer.count(s),
    });

    const refsChars = refs.reduce((n, r) => n + r.content.length, 0);
    log?.info({ ...savings, refsChars }, savingsLogLine(savings, refsChars));
    await this.repo.upsertIntent(pull.id, intent);
    return intent;
  }
}
