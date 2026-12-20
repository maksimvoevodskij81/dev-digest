import type { Container } from '../../platform/container.js';
import type { FindingLinksResponse } from '@devdigest/shared/contracts/external-findings.js';
import { NotFoundError } from '../../platform/errors.js';
import { ReviewRepository } from './repository.js';
import { FindingLinksRepository } from './finding-links.repository.js';

/** Finding id -> what was made from it (eval case, skill note). Absent = nothing made. */
export class FindingLinksService {
  private pulls: ReviewRepository;
  private links: FindingLinksRepository;

  constructor(container: Container) {
    this.pulls = new ReviewRepository(container.db);
    this.links = new FindingLinksRepository(container.db);
  }

  async forPull(workspaceId: string, prId: string): Promise<FindingLinksResponse> {
    const pull = await this.pulls.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const ids = await this.links.findingIdsForPull(workspaceId, prId);
    const [cases, notes] = await Promise.all([
      this.links.evalCases(workspaceId, ids),
      this.links.skillNotes(workspaceId, ids),
    ]);

    const out: FindingLinksResponse = {};
    const slot = (id: string) => (out[id] ??= { eval_case: null, skill_note: null });
    // Rows come newest first: the first one per finding wins.
    for (const c of cases) {
      const s = slot(c.findingId);
      s.eval_case ??= { id: c.id, owner_kind: c.ownerKind, owner_id: c.ownerId };
    }
    for (const n of notes) {
      const s = slot(n.findingId);
      s.skill_note ??= { skill_id: n.skillId, skill_name: n.skillName, version: n.version };
    }
    return out;
  }
}
