import { z } from 'zod';
import { Skill, SkillType } from './knowledge.js';

/**
 * Skills for reviewer agents (L02 lab). A new file on purpose: existing
 * contracts are never edited, so Skill is extended here.
 * Import via `@devdigest/shared/contracts/skills(.js)` — the shared barrel is untouched.
 * Identical copy lives in client/src/vendor/shared/contracts/skills.ts.
 */

/** Upper bound for a skill body (markdown). Keeps prompts and imports sane. */
export const SKILL_BODY_MAX = 50_000;
/** Kebab-case skill name, e.g. `secret-leakage-gate`. */
export const SkillName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use kebab-case: lowercase letters, digits and dashes');

/** A skill in the list, with how many agents link it. */
export const SkillListItem = Skill.extend({ agent_count: z.number().int().nonnegative() });
export type SkillListItem = z.infer<typeof SkillListItem>;

/** One snapshot of a skill body. `current` marks the version the skill is on now. */
export const SkillVersion = z.object({
  version: z.number().int().positive(),
  body: z.string(),
  created_at: z.string(),
  current: z.boolean(),
  /** Why this version was made, e.g. "From finding <id> (source: copilot)". */
  change_note: z.string().nullish(),
});
export type SkillVersion = z.infer<typeof SkillVersion>;

/** Sources a user can create with. `extracted` belongs to the Conventions feature (HW 2). */
export const SkillCreateSource = z.enum(['manual', 'imported_url']);
export type SkillCreateSource = z.infer<typeof SkillCreateSource>;

export const SkillCreateInput = z.object({
  name: SkillName,
  description: z.string().max(500).default(''),
  type: SkillType,
  body: z.string().min(1).max(SKILL_BODY_MAX),
  enabled: z.boolean().default(true),
  source: SkillCreateSource.default('manual'),
});
export type SkillCreateInput = z.infer<typeof SkillCreateInput>;

/** Partial update. A changed `body` creates a new version; metadata keeps it. */
export const SkillUpdateInput = z
  .object({
    name: SkillName,
    description: z.string().max(500),
    type: SkillType,
    body: z.string().min(1).max(SKILL_BODY_MAX),
    enabled: z.boolean(),
    /** The finding this body change comes from; stored in the new version's change note. */
    from_finding: z.object({ finding_id: z.string().uuid() }),
    /** Version the editor started from; a different current version -> 409 `skill_version_conflict`, nothing written. */
    expected_version: z.number().int().positive(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type SkillUpdateInput = z.infer<typeof SkillUpdateInput>;

export const SkillRestoreInput = z.object({ version: z.number().int().positive() });
export type SkillRestoreInput = z.infer<typeof SkillRestoreInput>;

/** Import upload: a `.md` or `.zip` file as base64. Max 5 MB decoded (checked server-side). */
export const SKILL_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const SkillImportRequest = z.object({
  filename: z.string().min(1).max(255),
  content_base64: z.string().min(1).max(Math.ceil((SKILL_IMPORT_MAX_BYTES * 4) / 3) + 8),
});
export type SkillImportRequest = z.infer<typeof SkillImportRequest>;

/** Import preview — nothing is saved until the user confirms with a normal create. */
export const SkillImportPreview = z.object({
  name: z.string(),
  description: z.string(),
  type: SkillType,
  body: z.string(),
  /** File inside the upload the skill core was read from (e.g. `SKILL.md`). */
  source_file: z.string(),
  /** Every other file in the archive — never read, never executed. */
  ignored_files: z.array(z.string()),
});
export type SkillImportPreview = z.infer<typeof SkillImportPreview>;

/** agentId → number of linked skills (agent tiles). */
export const AgentSkillCounts = z.record(z.string(), z.number().int().nonnegative());
export type AgentSkillCounts = z.infer<typeof AgentSkillCounts>;
