import type { Provider, WorkProfile } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import { WorkProfileRepository } from './repository.js';
import {
  classifyRepo,
  combineProfiles,
  mapRoute,
  tokenClassFor,
  type Classification,
  type LlmContext,
  type LlmRoute,
  type RepoSubject,
} from './helpers.js';

/** Application service: reads settings on every call (never cached, AC-3). No container import. */
export class WorkProfileService {
  private repo: Pick<WorkProfileRepository, 'workOwnersAllWorkspaces' | 'workSettings' | 'forkInfo'>;

  constructor(db: Db, repo?: WorkProfileService['repo']) {
    this.repo = repo ?? new WorkProfileRepository(db);
  }

  /** GitHub token class for an owner (AC-5); owners are the union over workspaces. */
  async tokenClassFor(owner: string): Promise<WorkProfile> {
    return tokenClassFor(owner, await this.repo.workOwnersAllWorkspaces());
  }

  async classify(workspaceId: string, subjects: RepoSubject[]): Promise<Classification> {
    if (subjects.length === 0) return { profile: 'personal', reason: null };
    const { owners } = await this.repo.workSettings(workspaceId);
    return this.classifyWith(workspaceId, subjects, owners);
  }

  async resolveRoute(
    configured: { provider: Provider; model: string },
    ctx: LlmContext,
  ): Promise<LlmRoute> {
    const { owners, models, personalModels } = await this.repo.workSettings(ctx.workspaceId);
    const c = await this.classifyWith(ctx.workspaceId, ctx.repos, owners);
    return mapRoute({
      profile: c.profile,
      configured,
      tier: ctx.tier,
      workModels: models,
      personalModels,
      enforced: owners.length > 0,
      reason: c.reason,
    });
  }

  private async classifyWith(
    workspaceId: string,
    subjects: RepoSubject[],
    owners: string[],
  ): Promise<Classification> {
    if (subjects.length === 0 || owners.length === 0) return { profile: 'personal', reason: null };
    // Fill in fork info only for subjects that lack it and are not already decided by owner.
    const missing = subjects.filter(
      (s) => s.forkCheck === undefined && classifyRepo({ ...s, forkCheck: 'not_fork' }, owners).profile === 'personal',
    );
    const found = missing.length
      ? await this.repo.forkInfo(workspaceId, missing.map((s) => s.fullName))
      : [];
    // Rows by lowercase name; two rows may differ only by case, so keep all and let every one count
    // (the strictest wins in combineProfiles).
    const byName = new Map<string, typeof found>();
    for (const r of found) {
      const k = r.fullName.toLowerCase();
      byName.set(k, [...(byName.get(k) ?? []), r]);
    }
    const filled = subjects.flatMap((s) => {
      if (s.forkCheck !== undefined) return [s];
      const rows = byName.get(s.fullName.toLowerCase());
      if (rows) {
        return rows.map((row) => ({
          ...s,
          forkParentOwner: row.forkParentOwner,
          forkSourceOwner: row.forkSourceOwner,
          forkCheck: row.forkCheck,
        }));
      }
      // Not found in the DB: a PR-body reference counts as not a fork (AC-2c); a studio repo stays
      // undefined -> work with a reason (fail safe).
      return [s.ref ? { ...s, forkCheck: 'not_fork' as const } : s];
    });
    return combineProfiles(filled.map((s) => classifyRepo(s, owners)));
  }
}
