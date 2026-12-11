import { pgTable, uuid, text, check, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { now } from './_shared';
import { workspaces } from './core';
import { agents } from './agents';
import { skills } from './skills';

// ============================================================ Project context
// A reference (owner, repo-relative path) only: no document text and no repo id
// are stored (AC-17). Exactly one owner column is set, matching `owner_kind`.
export const projectDocAttachments = pgTable(
  'project_doc_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['agent', 'skill'] }).notNull(),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id').references(() => skills.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    createdAt: now(),
  },
  (t) => ({
    agentPathUq: uniqueIndex('project_doc_attachments_agent_path_uq').on(t.agentId, t.path),
    skillPathUq: uniqueIndex('project_doc_attachments_skill_path_uq').on(t.skillId, t.path),
    ownerCk: check(
      'project_doc_attachments_owner_ck',
      sql`(${t.ownerKind} = 'agent' AND ${t.agentId} IS NOT NULL AND ${t.skillId} IS NULL) OR (${t.ownerKind} = 'skill' AND ${t.skillId} IS NOT NULL AND ${t.agentId} IS NULL)`,
    ),
  }),
);
