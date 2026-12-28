/** Constants for the conventions module (spec docs/lab2/conventions-spec.md). */

/** C2 — how many ranked source files repo-intel contributes to a scan. */
export const CONVENTION_SAMPLE_COUNT = 12;

/** C2 — max config files added to the sample (root + first-level dirs). */
export const CONVENTION_MAX_CONFIG_FILES = 12;

/** C2 — each sampled file is truncated to this many lines… */
export const SAMPLE_MAX_LINES = 300;

/** …and this many bytes (UTF-8) before it goes into the prompt. */
export const SAMPLE_MAX_BYTES = 12 * 1024;

/** Marker appended to a truncated sample (outside the evidence the model may quote). */
export const TRUNCATION_MARKER = '… [truncated]';

/** C3 — structured-output schema name (MockLLMProvider fixtures key on it). */
export const EXTRACTION_SCHEMA_NAME = 'ConventionExtraction';

/** Timeout for the single extraction call. */
export const EXTRACTION_TIMEOUT_MS = 180_000;

/** First-level directories never scanned for config files. */
export const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'vendor', 'out']);

/** C2 — C# paths never sampled: dot-dirs, build output, EF migrations, tests, generated code. */
export const CSHARP_SKIP_PATH =
  /(^|\/)(\.[^/]*|bin|obj|([^/]*[._-])?(migrations?|(unit|integration)?tests?))\/|\.(designer|g|generated)\.cs$/i;

/** C8 — name of the single skill built from accepted conventions. */
export const CONVENTIONS_SKILL_NAME = 'repo-conventions';

/** Category used when the model/legacy row has none. */
export const DEFAULT_CATEGORY = 'general';

/** Evidence gate: a snippet must carry at least this many non-space chars (no `}` or `import`). */
export const EVIDENCE_MIN_CHARS = 8;

/** Evidence gate: a snippet may span at most this many lines of the file. */
export const EVIDENCE_MAX_LINES = 10;
