import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const readSpy = vi.hoisted(() => vi.fn());
vi.mock('node:fs/promises', async (orig) => {
  const actual = await orig<typeof import('node:fs/promises')>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const h = await actual.open(...args);
      const read = h.read.bind(h);
      h.read = ((...a: unknown[]) => {
        readSpy(...a);
        return (read as (...x: unknown[]) => unknown)(...a);
      }) as typeof h.read;
      return h;
    },
  };
});

import { cloneExists, readCloneDoc, walkCloneFiles } from '../src/platform/clone-docs.js';

const posix = process.platform !== 'win32';
let base: string;
let root: string;
let outside: string;
const strict = { maxBytes: 512 * 1024, mode: 'strict' } as const;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'clone-docs-'));
  root = join(base, 'clone');
  outside = join(base, 'outside');
  await mkdir(join(root, 'a', 'b', 'specs'), { recursive: true });
  await mkdir(join(root, 'node_modules', 'p', 'docs'), { recursive: true });
  await mkdir(join(root, '.git', 'docs'), { recursive: true });
  await mkdir(join(root, 'docs'), { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(root, 'a', 'b', 'specs', 'x.md'), '# x\n');
  await writeFile(join(root, 'node_modules', 'p', 'docs', 'q.md'), 'q');
  await writeFile(join(root, '.git', 'docs', 'r.md'), 'r');
  await writeFile(join(outside, 'secret.md'), 'secret');
  await writeFile(join(root, 'docs', 'big.md'), 'a'.repeat(600 * 1024));
  await writeFile(join(root, 'docs', 'bad.md'), Buffer.from([0x61, 0xff, 0xfe, 0x62]));
  await writeFile(join(root, 'docs', 'nul.md'), Buffer.from('ab\0cd'));
  await writeFile(join(root, 'docs', 'multi.md'), 'é'.repeat(10)); // 20 bytes
  if (posix) {
    await symlink('../node_modules/p/docs/q.md', join(root, 'docs', 'link.md'));
    await symlink(join(outside, 'secret.md'), join(root, 'docs', 'out.md'));
    await symlink(join(root, 'a'), join(root, 'docs', 'dirlink'));
    await symlink('../a/b/specs/x.md', join(root, 'docs', 'ok-link.md'));
  }
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('walkCloneFiles', () => {
  it('finds nested files and skips .git and node_modules', async () => {
    const rels = (await walkCloneFiles(root)).map((f) => f.rel);
    expect(rels).toContain('a/b/specs/x.md');
    expect(rels.some((r) => r.includes('node_modules'))).toBe(false);
    expect(rels.some((r) => r.startsWith('.git/'))).toBe(false);
  });

  it('returns metadata with forward slashes', async () => {
    const f = (await walkCloneFiles(root)).find((x) => x.rel === 'a/b/specs/x.md');
    expect(f?.sizeBytes).toBe(4);
    expect(f?.mtime).toBeInstanceOf(Date);
  });

  it('returns [] for a missing root', async () => {
    expect(await walkCloneFiles(join(root, 'nope'))).toEqual([]);
  });

  it.skipIf(!posix)('does not list symlinks to excluded targets, outside files or directories', async () => {
    const rels = (await walkCloneFiles(root)).map((f) => f.rel);
    expect(rels).not.toContain('docs/link.md');
    expect(rels).not.toContain('docs/out.md');
    expect(rels.some((r) => r.startsWith('docs/dirlink'))).toBe(false);
    expect(rels).toContain('docs/ok-link.md');
  });
});

describe('readCloneDoc', () => {
  it('reads a normal file', async () => {
    const r = await readCloneDoc(root, 'a/b/specs/x.md', strict);
    expect(r).toMatchObject({ ok: true, text: '# x\n', sizeBytes: 4, truncated: false });
  });

  it('not_found for a missing file', async () => {
    expect(await readCloneDoc(root, 'docs/missing.md', strict)).toEqual({ ok: false, reason: 'not_found' });
  });

  it('clone_missing for a missing root', async () => {
    expect(await readCloneDoc(join(root, 'nope'), 'x.md', strict)).toEqual({ ok: false, reason: 'clone_missing' });
  });

  it('rejects ../ and absolute paths', async () => {
    expect(await readCloneDoc(root, '../x.md', strict)).toMatchObject({ ok: false });
    expect(await readCloneDoc(root, '/etc/passwd', strict)).toMatchObject({ ok: false });
    expect(await readCloneDoc(root, 'a/../../outside/secret.md', strict)).toEqual({ ok: false, reason: 'outside_repo' });
    expect(await readCloneDoc(root, 'a\0.md', strict)).toMatchObject({ ok: false });
  });

  it('not_allowed for excluded directories read directly', async () => {
    expect(await readCloneDoc(root, 'node_modules/p/docs/q.md', strict)).toEqual({ ok: false, reason: 'not_allowed' });
    expect(await readCloneDoc(root, '.git/docs/r.md', strict)).toEqual({ ok: false, reason: 'not_allowed' });
  });

  it('not_allowed for a directory', async () => {
    expect(await readCloneDoc(root, 'a/b', strict)).toEqual({ ok: false, reason: 'not_allowed' });
  });

  it.skipIf(!posix)('symlink to an excluded target -> not_allowed', async () => {
    expect(await readCloneDoc(root, 'docs/link.md', strict)).toEqual({ ok: false, reason: 'not_allowed' });
  });

  it.skipIf(!posix)('symlink outside the clone -> outside_repo', async () => {
    expect(await readCloneDoc(root, 'docs/out.md', strict)).toEqual({ ok: false, reason: 'outside_repo' });
  });

  it('strict: 600 KB file -> too_large without reading the body', async () => {
    readSpy.mockClear();
    expect(await readCloneDoc(root, 'docs/big.md', strict)).toEqual({ ok: false, reason: 'too_large' });
    expect(readSpy).not.toHaveBeenCalled();
  });

  it('prefix: 600 KB file -> truncated with valid UTF-8', async () => {
    const r = await readCloneDoc(root, 'docs/big.md', { maxBytes: 512 * 1024, mode: 'prefix' });
    expect(r.ok && r.truncated).toBe(true);
    expect(r.ok && r.text.length).toBe(512 * 1024);
    expect(r.ok && r.sizeBytes).toBe(600 * 1024);
  });

  it('prefix: cuts back to a complete UTF-8 character', async () => {
    const r = await readCloneDoc(root, 'docs/multi.md', { maxBytes: 5, mode: 'prefix' });
    expect(r).toMatchObject({ ok: true, truncated: true, text: 'éé' });
  });

  it('invalid UTF-8 and NUL -> unreadable', async () => {
    expect(await readCloneDoc(root, 'docs/bad.md', strict)).toEqual({ ok: false, reason: 'unreadable' });
    expect(await readCloneDoc(root, 'docs/nul.md', strict)).toEqual({ ok: false, reason: 'unreadable' });
  });
});

describe('cloneExists', () => {
  it('true for a directory, false otherwise', async () => {
    expect(await cloneExists(root)).toBe(true);
    expect(await cloneExists(join(root, 'nope'))).toBe(false);
    expect(await cloneExists(join(root, 'a', 'b', 'specs', 'x.md'))).toBe(false);
  });
});
