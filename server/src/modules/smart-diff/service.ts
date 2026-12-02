import type { SmartDiff } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import type { ReviewRepository } from '../reviews/repository.js';
import { buildSmartDiff, selectLatestReviews } from './helpers.js';

/**
 * Smart Diff use case: role-grouped PR files + finding lines from the latest stored reviews.
 * Deterministic and DB-only: no LLM, GitHub or git call.
 */
export class SmartDiffService {
  private repo: ReviewRepository;

  constructor(
    private container: Container,
    repo?: ReviewRepository,
  ) {
    this.repo = repo ?? container.reviewRepo;
  }

  async get(workspaceId: string, prId: string): Promise<SmartDiff> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const [files, rows] = await Promise.all([
      this.repo.getPrFiles(pull.id),
      this.repo.reviewsForPull(pull.id),
    ]);
    return buildSmartDiff(files, selectLatestReviews(rows).flatMap((r) => r.findings));
  }
}
