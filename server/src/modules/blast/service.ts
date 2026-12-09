import type { BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import type { ReviewRepository } from '../reviews/repository.js';
import { buildBlastResponse } from './helpers.js';

/** pino-compatible logger subset. */
export interface BlastLog {
  info(obj: unknown, msg?: string): void;
}

/**
 * Blast radius for one PR. Reads the persisted repo-intel index through the facade
 * (one call + index state), maps it with the pure helper. No LLM, no GitHub, no parsing.
 */
export class BlastService {
  private repo: ReviewRepository;

  constructor(
    private container: Container,
    repo?: ReviewRepository,
  ) {
    this.repo = repo ?? container.reviewRepo;
  }

  async get(workspaceId: string, prId: string, log?: BlastLog): Promise<BlastRadiusResponse> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const [files, repoRow] = await Promise.all([this.repo.getPrFiles(prId), this.repo.getRepo(pull.repoId)]);
    const paths = files.map((f) => f.path);

    const intel = this.container.repoIntel;
    const [blast, state] = await Promise.all([
      intel.getBlastRadius(pull.repoId, paths),
      intel.getIndexState(pull.repoId),
    ]);

    const out = buildBlastResponse({
      blast,
      state,
      repoId: pull.repoId,
      repoFullName: repoRow?.fullName ?? '',
      headSha: pull.headSha,
    });

    log?.info(
      {
        prId,
        repoId: pull.repoId,
        files: paths.length,
        indexStatus: state.status,
        indexedSha: state.lastIndexedSha ?? null,
        degraded: out.degraded,
        reason: out.reason,
        callers: out.stats.callers,
      },
      state.status === 'full' || state.status === 'partial'
        ? 'blast: read persisted index (no parse, no LLM)'
        : 'blast: no usable index, facade fallback (no LLM)',
    );
    return out;
  }
}
