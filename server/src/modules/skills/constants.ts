import { SKILL_IMPORT_MAX_BYTES } from '@devdigest/shared/contracts/skills.js';

/** Constants for the skills module. */

/** Version a newly-created skill starts at (R2). */
export const INITIAL_SKILL_VERSION = 1;

/** Max entries (files + directories) accepted in an imported `.zip`. */
export const SKILL_IMPORT_MAX_ENTRIES = 200;

/** Name used when neither the frontmatter nor the file name yields a usable one. */
export const FALLBACK_SKILL_NAME = 'imported-skill';

/** Max length of a derived skill name (matches the `SkillName` contract). */
export const SKILL_NAME_MAX = 80;

/** The canonical skill core file inside an archive (matched case-insensitively). */
export const SKILL_CORE_FILE = 'skill.md';

/**
 * Body limit for `POST /skills/import`: the base64 of a max-size upload + JSON overhead.
 * The app-wide limit is 1 MB (app.ts), which would 413 any import over ~750 KB decoded.
 */
export const SKILL_IMPORT_BODY_LIMIT = Math.ceil((SKILL_IMPORT_MAX_BYTES * 4) / 3) + 4096;
