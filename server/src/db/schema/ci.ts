import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  timestamp,
  doublePrecision,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { agents } from './agents';
import { agentRuns } from './runs';

export const ciInstallations = pgTable(
  'ci_installations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Nullable: rows created before export-to-ci have no workspace. */
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repo: text('repo').notNull(),
    targetType: text('target_type', { enum: ['gha', 'circle', 'jenkins', 'cli'] }).notNull(),
    installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow().notNull(),
    postAs: text('post_as'),
    triggers: jsonb('triggers'),
    base: text('base'),
    branch: text('branch').default('devdigest/ci'),
    prUrl: text('pr_url'),
    workflowPath: text('workflow_path'),
    checkName: text('check_name'),
    workflowVersion: integer('workflow_version').notNull().default(1),
    workflowHash: text('workflow_hash'),
    manifestHash: text('manifest_hash'),
    repositoryId: bigint('repository_id', { mode: 'number' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  },
  (t) => [uniqueIndex('ci_installations_agent_repo_target_uq').on(t.agentId, t.repo, t.targetType)],
);

export const ciRuns = pgTable(
  'ci_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ciInstallationId: uuid('ci_installation_id').references(() => ciInstallations.id, {
      onDelete: 'set null',
    }),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    agentRunId: uuid('agent_run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
    repo: text('repo'),
    repositoryId: bigint('repository_id', { mode: 'number' }),
    commitSha: text('commit_sha'),
    ghRunId: bigint('gh_run_id', { mode: 'number' }),
    ghRunAttempt: integer('gh_run_attempt'),
    verdict: text('verdict'),
    durationMs: integer('duration_ms'),
    manifestVersion: text('manifest_version'),
    model: text('model'),
    prNumber: integer('pr_number'),
    ranAt: timestamp('ran_at', { withTimezone: true }),
    status: text('status'),
    findingsCount: integer('findings_count'),
    costUsd: doublePrecision('cost_usd'),
    githubUrl: text('github_url'),
    source: text('source'),
  },
  (t) => [
    uniqueIndex('ci_runs_repo_run_attempt_uq').on(t.repositoryId, t.ghRunId, t.ghRunAttempt),
    index('ci_runs_workspace_ran_at_idx').on(t.workspaceId, t.ranAt),
  ],
);
