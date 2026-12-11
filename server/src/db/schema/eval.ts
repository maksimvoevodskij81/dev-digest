import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  doublePrecision,
  primaryKey,
  unique,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './core';
import { pullRequests } from './pulls';
import { agents } from './agents';
import { skills } from './skills';

// ============================================================ Eval / Conformance / Compose

// owner_kind ties to exactly one of agent_id / skill_id, and owner_id to it.
const ownerCheckSql = sql`(owner_kind = 'agent' AND agent_id IS NOT NULL AND skill_id IS NULL AND owner_id = agent_id) OR (owner_kind = 'skill' AND skill_id IS NOT NULL AND agent_id IS NULL AND owner_id = skill_id)`;

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id').references(() => skills.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    status: text('status', { enum: ['draft', 'active'] })
      .notNull()
      .default('active'),
    inputDiff: text('input_diff'),
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta'),
    expectedOutput: jsonb('expected_output'),
    notes: text('notes'),
    source: jsonb('source'),
    // No FK on purpose (EC-6): the case outlives the finding.
    sourceFindingId: uuid('source_finding_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('eval_cases_owner_name_unique').on(t.workspaceId, t.ownerKind, t.ownerId, t.name),
    uniqueIndex('eval_cases_source_finding_unique')
      .on(t.workspaceId, t.ownerKind, t.ownerId, t.sourceFindingId)
      .where(sql`${t.sourceFindingId} IS NOT NULL`),
    check('eval_cases_owner_check', ownerCheckSql),
  ],
);

// Per-owner lock row + dataset version counter.
export const evalDatasets = pgTable(
  'eval_datasets',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id').references(() => skills.id, { onDelete: 'cascade' }),
    version: integer('version').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.ownerKind, t.ownerId] }),
    check('eval_datasets_owner_check', ownerCheckSql),
  ],
);

// One "Run all evals" batch per workspace at a time (partial unique index below).
export const evalBatches = pgTable(
  'eval_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['active', 'done', 'interrupted'] }).notNull(),
    maxExecutions: integer('max_executions').notNull(),
    totalExecutions: integer('total_executions').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('eval_batches_one_active_per_ws')
      .on(t.workspaceId)
      .where(sql`${t.status} = 'active'`),
    index('eval_batches_ws_created_idx').on(t.workspaceId, t.createdAt.desc()),
  ],
);

export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id').references(() => skills.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['queued', 'running', 'done', 'partial', 'failed'] }).notNull(),
    scope: text('scope').notNull(),
    trials: integer('trials').notNull().default(1),
    datasetVersion: integer('dataset_version').notNull(),
    caseIds: jsonb('case_ids'),
    // Denormalised so list/trend queries never read the big jsonb columns.
    model: text('model'),
    provider: text('provider'),
    promptVersionLabel: text('prompt_version_label'),
    frozenCases: jsonb('frozen_cases'),
    config: jsonb('config'),
    metrics: jsonb('metrics'),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    error: text('error'),
    // Skill paired runs: 2 arms (with/without); agent and legacy runs: 1.
    arms: integer('arms').notNull().default(1),
    batchId: uuid('batch_id').references(() => evalBatches.id, { onDelete: 'set null' }),
    // Frozen host agent of a skill run. No FK on purpose (EC-20): the run outlives the agent.
    hostAgentId: uuid('host_agent_id'),
    hostAgentName: text('host_agent_name'),
    estimatedCostUsd: doublePrecision('estimated_cost_usd'),
    estimatedDurationMs: integer('estimated_duration_ms'),
    skillDisabledAtStart: boolean('skill_disabled_at_start').notNull().default(false),
    pairing: jsonb('pairing'),
  },
  (t) => [
    uniqueIndex('eval_runs_one_active_per_owner')
      .on(t.ownerKind, t.ownerId)
      .where(sql`${t.status} IN ('queued','running')`),
    index('eval_runs_owner_started_idx').on(t.workspaceId, t.ownerKind, t.ownerId, t.startedAt.desc()),
    index('eval_runs_ws_model_started_idx').on(t.workspaceId, t.model, t.startedAt.desc()),
    check('eval_runs_owner_check', ownerCheckSql),
  ],
);

// Per-owner outcome of a batch. No owner FK: the report outlives a deleted owner (frozen names).
export const evalBatchItems = pgTable(
  'eval_batch_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => evalBatches.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    ownerName: text('owner_name').notNull(),
    hostAgentId: uuid('host_agent_id'),
    hostAgentName: text('host_agent_name'),
    outcome: text('outcome', { enum: ['queued', 'skipped', 'error'] }).notNull(),
    reason: text('reason'),
    message: text('message'),
    runId: uuid('run_id').references(() => evalRuns.id, { onDelete: 'set null' }),
    executions: integer('executions').notNull(),
    estimatedCostUsd: doublePrecision('estimated_cost_usd'),
    estimatedDurationMs: integer('estimated_duration_ms'),
  },
  (t) => [unique('eval_batch_items_batch_position_unique').on(t.batchId, t.position)],
);

export const evalRunResults = pgTable(
  'eval_run_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    // No FK: results keep the frozen case id after the case is deleted.
    caseId: uuid('case_id').notNull(),
    caseName: text('case_name').notNull(),
    trial: integer('trial').notNull(),
    findings: jsonb('findings'),
    expectations: jsonb('expectations'),
    dropped: jsonb('dropped'),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    groundingPassRate: doublePrecision('grounding_pass_rate'),
    pass: boolean('pass'),
    outcome: text('outcome', { enum: ['pass', 'fail', 'error'] }).notNull(),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
    error: text('error'),
    // null = single-arm (agent run or legacy row).
    arm: text('arm', { enum: ['with', 'without'] }),
  },
  (t) => [
    unique('eval_run_results_run_case_trial_arm_unique')
      .on(t.runId, t.caseId, t.trial, t.arm)
      .nullsNotDistinct(),
  ],
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
