import { and, eq, inArray, sql } from 'drizzle-orm';
import type { PersonalModels, WorkModels } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { PERSONAL_MODELS_KEY, WORK_MODELS_KEY, WORK_OWNERS_KEY } from './constants.js';
import { normalizeOwners, parseWorkSettings, type RepoSubject } from './helpers.js';

export class WorkProfileRepository {
  constructor(private db: Db) {}

  /**
   * Union of `work_owners` over ALL workspaces. Deliberately not scoped by workspaceId:
   * the git adapter has no workspace id and the app is single-workspace
   * (adapters/auth/local.ts), so the token choice reads every workspace.
   */
  async workOwnersAllWorkspaces(): Promise<string[]> {
    const rows = await this.db
      .select({ value: t.settings.value })
      .from(t.settings)
      .where(eq(t.settings.key, WORK_OWNERS_KEY));
    const all: string[] = [];
    for (const r of rows) all.push(...parseWorkSettings({ owners: r.value }).owners);
    return normalizeOwners(all);
  }

  async workSettings(workspaceId: string): Promise<{ owners: string[]; models: WorkModels; personalModels: PersonalModels }> {
    const rows = await this.db
      .select({ key: t.settings.key, value: t.settings.value })
      .from(t.settings)
      .where(
        and(
          eq(t.settings.workspaceId, workspaceId),
          inArray(t.settings.key, [WORK_OWNERS_KEY, WORK_MODELS_KEY, PERSONAL_MODELS_KEY]),
        ),
      );
    return parseWorkSettings({
      owners: rows.find((r) => r.key === WORK_OWNERS_KEY)?.value,
      models: rows.find((r) => r.key === WORK_MODELS_KEY)?.value,
      personalModels: rows.find((r) => r.key === PERSONAL_MODELS_KEY)?.value,
    });
  }

  /** One query for all subjects; repos not found are simply absent from the result. */
  async forkInfo(workspaceId: string, fullNames: string[]): Promise<RepoSubject[]> {
    if (fullNames.length === 0) return [];
    return this.db
      .select({
        owner: t.repos.owner,
        fullName: t.repos.fullName,
        forkParentOwner: t.repos.forkParentOwner,
        forkSourceOwner: t.repos.forkSourceOwner,
        forkCheck: t.repos.forkCheck,
      })
      .from(t.repos)
      // case-insensitive: a PR body may write `Colleague/API` for the stored `colleague/api` (AC-2c)
      .where(
        and(
          eq(t.repos.workspaceId, workspaceId),
          inArray(sql`lower(${t.repos.fullName})`, fullNames.map((n) => n.toLowerCase())),
        ),
      );
  }
}
