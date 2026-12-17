import { and, desc, eq, ne } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { CiInstallationRow } from '../../db/rows.js';

export interface UpsertInstallation {
  workspaceId: string;
  agentId: string;
  repo: string;
  targetType: 'gha';
  postAs: string;
  triggers: string[];
  base: string;
  branch: string;
  prUrl: string | null;
  workflowPath: string;
  checkName: string;
  workflowVersion: number;
  workflowHash: string;
  manifestHash: string;
  repositoryId: number | null;
}

/** Workspace-scoped data access for `ci_installations` (+ the repo lookup export needs). */
export class CiInstallationsRepository {
  constructor(private db: Db) {}

  async getWorkspaceRepo(workspaceId: string, fullName: string) {
    const [row] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, fullName)));
    return row;
  }

  async upsertInstallation(v: UpsertInstallation): Promise<CiInstallationRow> {
    const { agentId, repo, targetType, ...rest } = v;
    const [row] = await this.db
      .insert(t.ciInstallations)
      .values(v)
      .onConflictDoUpdate({
        target: [t.ciInstallations.agentId, t.ciInstallations.repo, t.ciInstallations.targetType],
        set: { ...rest, updatedAt: new Date() },
      })
      .returning();
    return row!;
  }

  async listByAgent(workspaceId: string, agentId: string): Promise<CiInstallationRow[]> {
    return this.db
      .select()
      .from(t.ciInstallations)
      .where(and(eq(t.ciInstallations.workspaceId, workspaceId), eq(t.ciInstallations.agentId, agentId)))
      .orderBy(desc(t.ciInstallations.installedAt));
  }

  async getByKey(workspaceId: string, agentId: string, repo: string, targetType: 'gha') {
    const [row] = await this.db
      .select()
      .from(t.ciInstallations)
      .where(
        and(
          eq(t.ciInstallations.workspaceId, workspaceId),
          eq(t.ciInstallations.agentId, agentId),
          eq(t.ciInstallations.repo, repo),
          eq(t.ciInstallations.targetType, targetType),
        ),
      );
    return row;
  }

  /** Another agent's installation that writes the same workflow file in the same repo (EC-15). */
  async findOtherByWorkflowPath(workspaceId: string, agentId: string, repo: string, path: string) {
    const [row] = await this.db
      .select()
      .from(t.ciInstallations)
      .where(
        and(
          eq(t.ciInstallations.workspaceId, workspaceId),
          eq(t.ciInstallations.repo, repo),
          eq(t.ciInstallations.targetType, 'gha'),
          eq(t.ciInstallations.workflowPath, path),
          ne(t.ciInstallations.agentId, agentId),
        ),
      );
    return row;
  }
}
