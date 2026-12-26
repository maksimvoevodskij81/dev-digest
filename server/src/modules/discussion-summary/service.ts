import type { DiscussionSummary, PrDiscussion } from '@devdigest/shared/contracts/pr-discussion.js';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { routeOf } from '../../platform/llm-routing.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { safeErrorMessage } from '../eval/redact.js';
import { buildDiscussion } from '../external-findings/discussion.js';
import { ExternalFindingsRepository } from '../external-findings/repository.js';
import { unavailable } from '../external-findings/service.js';
import { buildSummaryPrompt, buildUnits, groundSummary, hasLiveLine, SummaryModelOutput } from './summary.js';

/** Files read for the code check. */
const MAX_FILES = 20;

// shortcut: summaries live in memory and are lost on a server restart, store them in a table if that hurts.
const cache = new Map<string, DiscussionSummary>();
const CACHE_MAX = 200;

/** The model summary of a PR discussion. Runs only on request; one model call. */
export class DiscussionSummaryService {
  constructor(
    private container: Container,
    private repo: Pick<ExternalFindingsRepository, 'getPullWithRepo'> = new ExternalFindingsRepository(container.db),
    private now: () => Date = () => new Date(),
    private resolveModel: typeof resolveFeatureModel = resolveFeatureModel,
  ) {}

  private async find(workspaceId: string, prId: string) {
    const found = await this.repo.getPullWithRepo(workspaceId, prId);
    if (!found) throw new NotFoundError('Pull request not found');
    return found;
  }

  async get(workspaceId: string, prId: string): Promise<DiscussionSummary | null> {
    await this.find(workspaceId, prId);
    return cache.get(prId) ?? null;
  }

  async generate(workspaceId: string, prId: string): Promise<DiscussionSummary> {
    const { pr, repo } = await this.find(workspaceId, prId);
    const ref = { owner: repo.owner, name: repo.name };
    const { gh, raw } = await this.read(ref, pr.number);
    const d = buildDiscussion(raw, this.now().toISOString());
    if (!d.complete) {
      throw new AppError('DISCUSSION_INCOMPLETE', 'Not all comments could be read from GitHub, so no summary was made.', 502);
    }
    if (d.loaded === 0) throw new ValidationError('This pull request has no comments to summarize.');

    const units = buildUnits(d, await this.readCode(gh, ref, raw.head_sha, d), raw.author);
    const prompt = buildSummaryPrompt(units, (s) => this.container.tokenizer.count(s));
    const choice = await this.resolveModel(this.container, workspaceId, 'risk_brief');
    const llm = await this.container.llm(choice.provider, {
      workspaceId,
      repos: [{
        owner: repo.owner,
        fullName: `${repo.owner}/${repo.name}`,
        forkParentOwner: repo.forkParentOwner ?? null,
        forkSourceOwner: repo.forkSourceOwner ?? null,
        forkCheck: repo.forkCheck,
      }],
      model: choice.model,
      tier: 'review',
    });
    const result = await llm.completeStructured({
      model: routeOf(llm)?.model ?? choice.model,
      schema: SummaryModelOutput,
      schemaName: 'DiscussionSummary',
      messages: prompt.messages,
      temperature: 0,
      maxRetries: 1,
    }).catch((err: unknown) => {
      // Provider errors can repeat a key; our own errors are already safe.
      if (err instanceof AppError) throw err;
      throw new AppError('DISCUSSION_SUMMARY_FAILED', `The model call failed: ${safeErrorMessage(err)}`, 502);
    });
    const summary: DiscussionSummary = {
      generated_at: d.fetched_at,
      model: result.model,
      cost_usd: result.costUsd,
      fingerprint: d.fingerprint,
      ...groundSummary(result.data, units, prompt.sent),
    };
    cache.delete(prId);
    cache.set(prId, summary);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    return summary;
  }

  private async read(ref: { owner: string; name: string }, number: number) {
    try {
      const gh = await this.container.github(ref.owner);
      return { gh, raw: await gh.getDiscussion(ref, number) };
    } catch (err) {
      throw unavailable(err);
    }
  }

  /** Current text of the files with threads that still need a look. A file we can not read means "cannot tell". */
  private async readCode(
    gh: Awaited<ReturnType<Container['github']>>,
    ref: { owner: string; name: string },
    sha: string,
    d: PrDiscussion,
  ): Promise<Map<string, string>> {
    const paths = [...new Set(d.threads.filter((t) => t.status !== 'closed' && hasLiveLine(t)).map((t) => t.path))].slice(0, MAX_FILES);
    const texts = await Promise.all(paths.map((p) => gh.getFileAt(ref, sha, p).catch(() => null)));
    return new Map(paths.flatMap((p, i) => (texts[i] == null ? [] : [[p, texts[i]!]])));
  }
}
