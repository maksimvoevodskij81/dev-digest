import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { SKILL_IMPORT_MAX_BYTES } from '@devdigest/shared/contracts/skills.js';
import {
  buildImportPreview,
  nextVersion,
  parseFrontmatter,
  pickCoreFile,
  toKebabName,
  toSkillVersionDto,
} from '../src/modules/skills/helpers.js';
import { ValidationError } from '../src/platform/errors.js';

/** Pure skills helpers: import parsing (R7) and the version rule (R2/R3). */

const b64 = (bytes: Uint8Array | string) =>
  Buffer.from(typeof bytes === 'string' ? strToU8(bytes) : bytes).toString('base64');

const zipB64 = (files: Record<string, string>) =>
  b64(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));

describe('parseFrontmatter', () => {
  it('reads name/description/type and strips quotes; body is the rest', () => {
    const md = '---\nname: my-skill\ndescription: "Use when X"\ntype: security\n---\n# Rules\n- one\n';
    const { meta, body } = parseFrontmatter(md);
    expect(meta).toEqual({ name: 'my-skill', description: 'Use when X', type: 'security' });
    expect(body).toBe('# Rules\n- one');
  });

  it('handles CRLF and no frontmatter at all', () => {
    expect(parseFrontmatter('---\r\nname: a\r\n---\r\nbody\r\n')).toEqual({
      meta: { name: 'a' },
      body: 'body',
    });
    expect(parseFrontmatter('# Just body')).toEqual({ meta: {}, body: '# Just body' });
  });
});

describe('toKebabName', () => {
  it('derives kebab-case from file names', () => {
    expect(toKebabName('Secret Leakage_Gate.md')).toBe('secret-leakage-gate');
    expect(toKebabName('noThenChains.zip')).toBe('no-then-chains');
    expect(toKebabName('!!!.md')).toBe('imported-skill');
  });
});

describe('buildImportPreview — .md', () => {
  it('uses frontmatter when present', () => {
    const p = buildImportPreview(
      'whatever.md',
      b64('---\nname: secret-gate\ndescription: Use on every diff\ntype: security\n---\nNo secrets.'),
    );
    expect(p).toEqual({
      name: 'secret-gate',
      description: 'Use on every diff',
      type: 'security',
      body: 'No secrets.',
      source_file: 'whatever.md',
      ignored_files: [],
    });
  });

  it('falls back to the file name and type custom (invalid type)', () => {
    const p = buildImportPreview('Flaky Tests.md', b64('---\ntype: weird\n---\nBody'));
    expect(p.name).toBe('flaky-tests');
    expect(p.type).toBe('custom');
    expect(p.description).toBe('');
  });

  it('rejects an empty body', () => {
    expect(() => buildImportPreview('a.md', b64('---\nname: a\n---\n   \n'))).toThrow(ValidationError);
  });

  it('rejects an unknown extension', () => {
    expect(() => buildImportPreview('run.sh', b64('echo hi'))).toThrow(ValidationError);
    expect(() => buildImportPreview('noext', b64('x'))).toThrow(ValidationError);
  });

  it('rejects a decoded upload over the size limit', () => {
    const big = Buffer.alloc(SKILL_IMPORT_MAX_BYTES + 1, 'a').toString('base64');
    expect(() => buildImportPreview('big.md', big)).toThrow(/larger than/);
  });
});

describe('buildImportPreview — .zip', () => {
  it('reads SKILL.md and lists every other file as ignored (never executed)', () => {
    const p = buildImportPreview(
      'secret-gate.zip',
      zipB64({
        'secret-gate/SKILL.md': '---\ndescription: Use on diffs\ntype: security\n---\n# Gate',
        'secret-gate/run.sh': 'rm -rf /',
        'secret-gate/README.md': 'readme',
      }),
    );
    expect(p.source_file).toBe('secret-gate/SKILL.md');
    expect(p.body).toBe('# Gate');
    expect(p.type).toBe('security');
    expect(p.name).toBe('secret-gate'); // from the archive name
    expect(p.ignored_files.sort()).toEqual(['secret-gate/README.md', 'secret-gate/run.sh']);
  });

  it('matches skill.md case-insensitively and prefers the shallowest', () => {
    expect(pickCoreFile(['a/b/SKILL.md', 'x/skill.MD', 'notes.md'])).toBe('x/skill.MD');
  });

  it('falls back to the first top-level .md', () => {
    const p = buildImportPreview('k.zip', zipB64({ 'b.md': 'B body', 'a.md': 'A body', 'd/c.md': 'C' }));
    expect(p.source_file).toBe('a.md');
    expect(p.ignored_files.sort()).toEqual(['b.md', 'd/c.md']);
  });

  it('rejects a path with ..', () => {
    expect(() =>
      buildImportPreview('evil.zip', zipB64({ 'SKILL.md': 'ok', '../escape.sh': 'x' })),
    ).toThrow(/escapes/);
  });

  it('rejects an absolute entry path', () => {
    expect(() => buildImportPreview('evil.zip', zipB64({ 'SKILL.md': 'ok', '/etc/passwd': 'x' }))).toThrow(
      ValidationError,
    );
  });

  it('rejects more than 200 entries', () => {
    const files: Record<string, string> = { 'SKILL.md': 'ok' };
    for (let i = 0; i < 200; i++) files[`f${i}.txt`] = 'x';
    expect(() => buildImportPreview('many.zip', zipB64(files))).toThrow(/200 entries/);
  });

  it('rejects an archive without markdown core and garbage bytes', () => {
    expect(() => buildImportPreview('none.zip', zipB64({ 'run.sh': 'x' }))).toThrow(ValidationError);
    expect(() => buildImportPreview('bad.zip', b64('not a zip'))).toThrow(ValidationError);
  });
});

describe('version rules', () => {
  const existing = { body: 'v1 body', version: 3 };

  it('R2: a changed body bumps the version', () => {
    expect(nextVersion(existing, { body: 'new body' })).toEqual({ bodyChanged: true, version: 4 });
  });

  it('R2: metadata-only / identical body keeps the version', () => {
    expect(nextVersion(existing, {})).toEqual({ bodyChanged: false, version: 3 });
    expect(nextVersion(existing, { body: 'v1 body' })).toEqual({ bodyChanged: false, version: 3 });
  });

  it('R3: restoring an older body is a body change → new version', () => {
    expect(nextVersion(existing, { body: 'old body from v1' }).version).toBe(4);
  });

  it('marks the current version in the history DTO', () => {
    const row = { skillId: 's', version: 2, body: 'b', createdAt: new Date(0) };
    expect(toSkillVersionDto(row, 2).current).toBe(true);
    expect(toSkillVersionDto(row, 3).current).toBe(false);
  });
});
