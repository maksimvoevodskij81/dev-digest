import type { PrReviewComment } from '@devdigest/shared';
import type { ExternalImportResult, ExternalImportStatus } from '@devdigest/shared/contracts/external-findings.js';
import type { PrDiscussion } from '@devdigest/shared/contracts/pr-discussion.js';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError, WorkConfigError } from '../../platform/errors.js';
import { retryableExcept429 } from '../../platform/resilience.js';
import { safeErrorMessage } from '../eval/redact.js';
import { buildDiscussion } from './discussion.js';
import { IMPORT_MAX_COMMENTS, POLL_CONCURRENCY, POLL_MAX_PRS } from './constants.js';
import {
  classifyComment,
  isRateLimitError,
  planImport,
  resolveSources,
  selectPrsForPoll,
  tallySkips,
  toFindingFields,
  type ExternalFindingFields,
  type PollPr,
  type PollState,
  type SkipReason,
} from './helpers.js';
import { ExternalFindingsRepository } from './repository.js';

export const EXTERNAL_IMPORT_UNAVAILABLE = 'EXTERNAL_IMPORT_UNAVAILABLE';

/** pino-compatible logger subset. */
export interface ImportLog {
  warn(obj: unknown, msg?: string): void;
}

/** A PR row as the poll route holds it right after the upsert. */
export interface PollPrInput {
  id: string;
  status: string;
  updatedAt?: Date | string | null;
}

export interface PollImportResult {
  /** New plus updated findings over all imported PRs. */
  comments_imported: number;
  /** PRs whose import failed (the failure never reaches the poll). */
  comments_failed: number;
}

const GH_TOKEN_RE = /\b(gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,})\b/g;

/** Error text safe to store and show: keys and GitHub tokens masked, first line, short. */
function safeMessage(err: unknown): string {
  return safeErrorMessage(err).replace(GH_TOKEN_RE, '***');
}

/** Error of a failed GitHub read; a missing work token keeps its own error (it names the secret). */
function unavailable(err: unknown): unknown {
  if (err instanceof WorkConfigError) return err;
  return new AppError(
    EXTERNAL_IMPORT_UNAVAILABLE,
    `Could not read review comments from GitHub: ${safeMessage(err)}`,
    502,
    isRateLimitError(err) ? { rate_limited: true } : undefined,
  );
}

const toIso = (d: Date | string | null | undefined): string | null =>
  d == null ? null : d instanceof Date ? d.toISOString() : d;

/**
 * Import of external review comments (read only) as findings. Application layer: GitHub through
 * the port, storage through the repository, rules from the pure helpers.
 */
export class ExternalFindingsService {
  private repo: ExternalFindingsRepository;

  constructor(
    private container: Container,
    repo?: ExternalFindingsRepository,
    private now: () => Date = () => new Date(),
  ) {
    this.repo = repo ?? new ExternalFindingsRepository(container.db);
  }

  /** Import status of one PR; empty state when it never ran. 404 for a PR of another workspace. */
  async getStatus(workspaceId: string, prId: string): Promise<ExternalImportStatus> {
    const found = await this.repo.getPullWithRepo(workspaceId, prId);
    if (!found) throw new NotFoundError('Pull request not found');
    const s = await this.repo.getState(workspaceId, prId);
    return {
      last_attempt_at: toIso(s?.lastAttemptAt),
      last_success_at: toIso(s?.lastSuccessAt),
      last_error: s?.lastError ?? null,
      last_result: (s?.lastResult as ExternalImportResult | null | undefined) ?? null,
    };
  }

  /** The whole PR discussion, read live from GitHub; nothing is stored. */
  async getDiscussion(workspaceId: string, prId: string): Promise<PrDiscussion> {
    const found = await this.repo.getPullWithRepo(workspaceId, prId);
    if (!found) throw new NotFoundError('Pull request not found');
    const { pr, repo } = found;
    const sources = resolveSources(await this.repo.getSources(workspaceId));
    try {
      const gh = await this.container.github(repo.owner);
      const raw = await gh.getDiscussion({ owner: repo.owner, name: repo.name }, pr.number);
      return buildDiscussion(raw, sources, this.now().toISOString());
    } catch (err) {
      throw unavailable(err);
    }
  }

  /**
   * Import one PR now. Throws `WorkConfigError` (missing work token, names the secret) or
   * `AppError(EXTERNAL_IMPORT_UNAVAILABLE, 502)`; stored findings stay untouched on failure.
   */
  async importForPr(
    workspaceId: string,
    prId: string,
    opts: { limit?: number; poll?: boolean } = {},
  ): Promise<ExternalImportResult> {
    const found = await this.repo.getPullWithRepo(workspaceId, prId);
    if (!found) throw new NotFoundError('Pull request not found');
    const { pr, repo } = found;
    const attemptedAt = this.now();
    // Claim first: a second poll inside the claim window does not pick this PR again.
    await this.repo.saveState(workspaceId, prId, { lastAttemptAt: attemptedAt });

    let fetched: { comments: PrReviewComment[]; truncated: boolean };
    try {
      const gh = await this.container.github(repo.owner);
      fetched = await gh.listAllReviewComments({ owner: repo.owner, name: repo.name }, pr.number, {
        limit: opts.limit ?? IMPORT_MAX_COMMENTS,
        // A poll never waits on a rate limit: no retry on 429.
        ...(opts.poll ? { isRetryable: retryableExcept429 } : {}),
      });
    } catch (err) {
      const message = safeMessage(err);
      await this.repo.saveState(workspaceId, prId, { lastAttemptAt: attemptedAt, lastError: message });
      throw unavailable(err);
    }

    try {
      return await this.apply(workspaceId, prId, pr.author, fetched, attemptedAt);
    } catch (err) {
      await this.repo
        .saveState(workspaceId, prId, { lastAttemptAt: attemptedAt, lastError: safeMessage(err) })
        .catch(() => undefined);
      throw err;
    }
  }

  /** Classify, plan and write inside one per-PR lock; one review per source with comments. */
  private async apply(
    workspaceId: string,
    prId: string,
    prAuthorLogin: string,
    fetched: { comments: PrReviewComment[]; truncated: boolean },
    attemptedAt: Date,
  ): Promise<ExternalImportResult> {
    const sources = resolveSources(await this.repo.getSources(workspaceId));
    const authorComment = fetched.comments.find((c) => c.user.toLowerCase() === prAuthorLogin.toLowerCase());
    const prAuthor = { login: prAuthorLogin, user_type: authorComment?.user_type ?? null };

    const incoming: ExternalFindingFields[] = [];
    const sourceOf = new Map<number, string>();
    const authors = new Map<number, string>();
    const skips: { reason: SkipReason; author: string }[] = [];
    for (const c of fetched.comments) {
      const verdict = classifyComment(c, prAuthor, sources);
      if (verdict.kind === 'skip') {
        skips.push({ reason: verdict.reason, author: verdict.author });
        continue;
      }
      incoming.push(toFindingFields(c));
      sourceOf.set(c.id, verdict.source);
      authors.set(c.id, verdict.author);
    }
    const skipped_by_author = tallySkips(skips);

    return this.container.db.transaction(async (tx) => {
      await this.repo.lockImport(tx, prId);
      // A read that STARTED later already applied while this one waited: this snapshot is older, skip the write.
      const state = await this.repo.getState(workspaceId, prId, tx);
      if (state?.lastSuccessAt && state.lastSuccessAt.getTime() > attemptedAt.getTime()) {
        return (state.lastResult as ExternalImportResult | null) ?? {
          imported: 0, updated: 0, unchanged: 0, flagged_deleted: 0, skipped_by_author, truncated: fetched.truncated,
        };
      }
      const existing = await this.repo.findExternalFindings(tx, workspaceId, prId);
      const plan = planImport(
        existing,
        incoming,
        !fetched.truncated,
        fetched.comments.map((c) => c.id), // skipped comments still exist on GitHub
      );

      const existingSource = new Map(existing.map((e) => [e.id, e.source]));
      const bySource = new Map<string, { inserts: typeof plan.inserts; updates: typeof plan.updates; flagDeleted: string[] }>();
      const bucket = (s: string) => {
        let b = bySource.get(s);
        if (!b) bySource.set(s, (b = { inserts: [], updates: [], flagDeleted: [] }));
        return b;
      };
      for (const f of plan.inserts) bucket(sourceOf.get(f.externalId)!).inserts.push(f);
      for (const u of plan.updates) bucket(existingSource.get(u.id)!).updates.push(u);
      for (const id of plan.flagDeleted) bucket(existingSource.get(id)!).flagDeleted.push(id);

      // A source with nothing to write gets no review row (AC-65).
      for (const [source, part] of bySource) {
        const reviewId = await this.repo.upsertReview(tx, workspaceId, prId, source);
        await this.repo.applyPlan(tx, reviewId, source, part, authors);
      }

      const result: ExternalImportResult = {
        imported: plan.counts.imported,
        updated: plan.counts.updated,
        unchanged: plan.counts.unchanged,
        flagged_deleted: plan.counts.flagged_deleted,
        skipped_by_author,
        truncated: fetched.truncated,
      };
      // lastSuccessAt is the read START of the applied snapshot, so the stale check above compares
      // like with like. Only a full read counts as a success; a truncated one still reports its
      // result (truncated: true) and clears the old error, but keeps the earlier success time.
      await this.repo.saveState(
        workspaceId,
        prId,
        fetched.truncated
          ? { lastAttemptAt: attemptedAt, lastError: null, lastResult: result }
          : { lastAttemptAt: attemptedAt, lastSuccessAt: attemptedAt, lastError: null, lastResult: result },
        tx,
      );
      return result;
    });
  }

  /**
   * Import the PRs of one poll. Never throws: a failing PR is counted and logged (no secrets),
   * the others go on. At most POLL_MAX_PRS PRs, POLL_CONCURRENCY at a time; no retry on 429.
   */
  async importForPoll(
    workspaceId: string,
    _repo: { id?: string; owner: string; name: string },
    prs: PollPrInput[],
    log?: ImportLog,
  ): Promise<PollImportResult> {
    const out: PollImportResult = { comments_imported: 0, comments_failed: 0 };
    try {
      const rows = await this.repo.listStates(workspaceId, prs.map((p) => p.id));
      const states = new Map<string, PollState>(
        rows.map((r) => [r.prId, { last_attempt_at: toIso(r.lastAttemptAt), last_success_at: toIso(r.lastSuccessAt) }]),
      );
      const pollPrs: PollPr[] = prs.map((p) => ({ id: p.id, status: p.status, updated_at: toIso(p.updatedAt) }));
      const selected = selectPrsForPoll(pollPrs, states, new Date(), POLL_MAX_PRS);

      let next = 0;
      let rateLimited = false;
      const worker = async () => {
        while (next < selected.length && !rateLimited) {
          const pr = selected[next++]!;
          try {
            const r = await this.importForPr(workspaceId, pr.id, { poll: true });
            out.comments_imported += r.imported + r.updated;
          } catch (err) {
            out.comments_failed += 1;
            // Stop at the first rate limit: more calls only make it worse.
            if (err instanceof AppError && (err.details as { rate_limited?: boolean } | undefined)?.rate_limited) rateLimited = true;
            log?.warn({ prId: pr.id, err: safeMessage(err) }, 'external-findings: poll import failed');
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(POLL_CONCURRENCY, selected.length) }, worker));
    } catch (err) {
      log?.warn({ err: safeMessage(err) }, 'external-findings: poll import aborted');
    }
    return out;
  }
}
