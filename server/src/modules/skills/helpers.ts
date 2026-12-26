import { unzipSync } from 'fflate';
import { SkillType, type Skill } from '@devdigest/shared';
import {
  SKILL_BODY_MAX,
  SKILL_IMPORT_MAX_BYTES,
  type SkillImportPreview,
  type SkillListItem,
  type SkillVersion,
} from '@devdigest/shared/contracts/skills.js';
import { ValidationError } from '../../platform/errors.js';
import type { SkillRow, SkillVersionRow } from '../../db/rows.js';
import {
  FALLBACK_SKILL_NAME,
  SKILL_CORE_FILE,
  SKILL_IMPORT_MAX_ENTRIES,
  SKILL_NAME_MAX,
} from './constants.js';

/**
 * Pure helpers for the skills module: row → DTO mapping, the version rule (R2)
 * and the import parser (R7). No DB, no Container, no network.
 */

// ---- mapping ---------------------------------------------------------------

export function toSkillDto(row: SkillRow): Skill {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type,
    source: row.source,
    body: row.body,
    enabled: row.enabled,
    version: row.version,
    evidence_files: row.evidenceFiles ?? null,
  };
}

export function toSkillListItem(row: SkillRow, agentCount: number): SkillListItem {
  return { ...toSkillDto(row), agent_count: agentCount };
}

export function toSkillVersionDto(row: SkillVersionRow, currentVersion: number): SkillVersion {
  return {
    version: row.version,
    body: row.body,
    created_at: row.createdAt.toISOString(),
    current: row.version === currentVersion,
    change_note: row.changeNote ?? null,
  };
}

// ---- add-to-skill draft (AC-71) ----------------------------------------------

export const SKILL_DRAFT_RATIONALE_MAX = 1500;

export interface SkillDraftFinding {
  id: string;
  title: string;
  rationale: string;
  file: string;
  startLine: number;
  source: string;
  htmlUrl: string | null;
}

export function findingChangeNote(finding: { id: string; source: string }): string {
  return `From finding ${finding.id} (source: ${finding.source})`;
}

/**
 * Text the owner edits before saving it into a skill. Pure: no LLM, no write.
 * Everything is plain text (markdown the owner can edit); the rationale is cut
 * to 1,500 chars; the link is kept only for an https://github.com/ URL.
 */
export function buildFindingSkillDraft(f: SkillDraftFinding): { text: string; change_note: string } {
  const rationale = f.rationale.trim();
  const cut =
    rationale.length > SKILL_DRAFT_RATIONALE_MAX
      ? `${rationale.slice(0, SKILL_DRAFT_RATIONALE_MAX)}...`
      : rationale;
  const lines = [
    `- ${f.title.trim()}`,
    `  Where: ${f.file}:${f.startLine}`,
    `  Source: ${f.source}`,
  ];
  if (f.htmlUrl && f.htmlUrl.startsWith('https://github.com/')) lines.push(`  Link: ${f.htmlUrl}`);
  if (cut) lines.push(`  Why: ${cut.replace(/\r?\n/g, '\n       ')}`);
  return { text: lines.join('\n'), change_note: findingChangeNote(f) };
}

// ---- version rule (R2) -----------------------------------------------------

/**
 * Decide the version after an update. Only a changed body bumps the version
 * (and needs a new `skill_versions` row); metadata-only edits keep it.
 */
export function nextVersion(
  existing: Pick<SkillRow, 'body' | 'version'>,
  patch: { body?: string },
): { bodyChanged: boolean; version: number } {
  const bodyChanged = patch.body !== undefined && patch.body !== existing.body;
  return { bodyChanged, version: bodyChanged ? existing.version + 1 : existing.version };
}

// ---- import (R7) -----------------------------------------------------------

/** Derive a kebab-case skill name from free text / a file name. */
export function toKebabName(input: string): string {
  const kebab = input
    .replace(/\.[^./\\]+$/, '') // drop extension
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2') // camelCase → camel-Case
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SKILL_NAME_MAX)
    .replace(/-+$/g, '');
  return kebab || FALLBACK_SKILL_NAME;
}

export interface ParsedMarkdown {
  meta: Record<string, string>;
  body: string;
}

/**
 * Split an optional YAML-like frontmatter (`---` … `---`, flat `key: value`
 * lines) from the markdown body. No YAML engine: nothing in it is evaluated.
 */
export function parseFrontmatter(markdown: string): ParsedMarkdown {
  const text = markdown.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!match) return { meta: {}, body: text.trim() };
  const meta: Record<string, string> = {};
  for (const line of match[1]!.split('\n')) {
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line.trim());
    if (!kv) continue;
    meta[kv[1]!.toLowerCase()] = kv[2]!.trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return { meta, body: text.slice(match[0].length).trim() };
}

/** Extension of a path, lower-cased, without the dot ('' when none). */
function extOf(path: string): string {
  const base = path.split(/[/\\]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** Reject absolute paths and any `..` segment (zip-slip). */
export function assertSafeEntryPath(path: string): void {
  if (path.startsWith('/') || path.startsWith('\\') || /^[A-Za-z]:/.test(path)) {
    throw new ValidationError(`Archive entry has an absolute path: ${path}`);
  }
  if (path.split(/[/\\]/).some((seg) => seg === '..')) {
    throw new ValidationError(`Archive entry escapes the archive: ${path}`);
  }
}

/** Decode the base64 upload and enforce the size limit. */
export function decodeUpload(contentBase64: string): Uint8Array {
  const bytes = Buffer.from(contentBase64, 'base64');
  if (bytes.length === 0) throw new ValidationError('The uploaded file is empty');
  if (bytes.length > SKILL_IMPORT_MAX_BYTES) {
    throw new ValidationError(
      `The uploaded file is larger than ${SKILL_IMPORT_MAX_BYTES / (1024 * 1024)} MB`,
    );
  }
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length);
}

function depth(path: string): number {
  return path.split('/').filter(Boolean).length - 1;
}

/**
 * Pick the markdown core of an archive: `SKILL.md` (any case, any depth; the
 * shallowest wins, then alphabetical), else the first top-level `.md`
 * (alphabetical). Returns undefined when there is none.
 */
export function pickCoreFile(paths: string[]): string | undefined {
  const sorted = [...paths].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  const skillMd = sorted.find(
    (p) => (p.split('/').pop() ?? '').toLowerCase() === SKILL_CORE_FILE,
  );
  if (skillMd) return skillMd;
  return sorted.find((p) => depth(p) === 0 && extOf(p) === 'md');
}

interface ZipCore {
  sourceFile: string;
  markdown: string;
  ignored: string[];
}

/**
 * Read the core markdown out of a zip, in memory. Only the chosen `.md` entry
 * is ever decompressed — every other file is listed as ignored, never read.
 */
export function readZipCore(bytes: Uint8Array): ZipCore {
  const files: string[] = [];
  let entries = 0;
  // Pass 1: list + validate every entry without decompressing anything.
  try {
    unzipSync(bytes, {
      filter: (f) => {
        entries += 1;
        if (entries > SKILL_IMPORT_MAX_ENTRIES) {
          throw new ValidationError(
            `Archive has more than ${SKILL_IMPORT_MAX_ENTRIES} entries`,
          );
        }
        assertSafeEntryPath(f.name);
        if (!f.name.endsWith('/')) files.push(f.name);
        return false;
      },
    });
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError('The archive could not be read as a .zip file');
  }

  const sourceFile = pickCoreFile(files);
  if (!sourceFile) {
    throw new ValidationError('The archive has no SKILL.md and no top-level .md file');
  }

  // Pass 2: decompress ONLY the core file, with a size guard (zip bomb).
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(bytes, {
      filter: (f) => {
        if (f.name !== sourceFile) return false;
        if (f.originalSize > SKILL_IMPORT_MAX_BYTES) {
          throw new ValidationError(`${f.name} is larger than the import limit`);
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError('The archive could not be read as a .zip file');
  }
  const data = extracted[sourceFile];
  if (!data) throw new ValidationError(`Could not read ${sourceFile} from the archive`);

  return {
    sourceFile,
    markdown: new TextDecoder('utf-8').decode(data),
    ignored: files.filter((f) => f !== sourceFile),
  };
}

/**
 * Build an import preview from an uploaded `.md` or `.zip`. Never saves —
 * the client confirms with a normal create (`source: 'imported_url'`).
 */
export function buildImportPreview(filename: string, contentBase64: string): SkillImportPreview {
  const ext = extOf(filename);
  if (ext !== 'md' && ext !== 'zip') {
    throw new ValidationError('Unsupported file type: upload a .md or .zip file');
  }
  const bytes = decodeUpload(contentBase64);

  let markdown: string;
  let sourceFile: string;
  let ignored: string[] = [];
  if (ext === 'md') {
    markdown = new TextDecoder('utf-8').decode(bytes);
    sourceFile = filename;
  } else {
    const core = readZipCore(bytes);
    markdown = core.markdown;
    sourceFile = core.sourceFile;
    ignored = core.ignored;
  }

  const { meta, body } = parseFrontmatter(markdown);
  if (!body) throw new ValidationError(`${sourceFile} has no skill body`);
  if (body.length > SKILL_BODY_MAX) {
    throw new ValidationError(`Skill body is longer than ${SKILL_BODY_MAX} characters`);
  }

  const type = SkillType.safeParse(meta.type);
  const uploadBase = filename.split(/[/\\]/).pop() ?? filename;
  return {
    name: toKebabName(meta.name || uploadBase),
    description: meta.description ?? '',
    type: type.success ? type.data : 'custom',
    body,
    source_file: sourceFile,
    ignored_files: ignored,
  };
}
