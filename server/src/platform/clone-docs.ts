import { constants } from 'node:fs';
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Directory names that are never listed or read (AC-2). */
export const DEFAULT_SKIP_DIR_NAMES: readonly string[] = ['.git', 'node_modules'];

export interface CloneFileMeta {
  /** Clone-relative path, forward slashes. */
  rel: string;
  sizeBytes: number;
  mtime: Date;
}

export type CloneDocFailReason =
  | 'clone_missing'
  | 'not_found'
  | 'outside_repo'
  | 'not_allowed'
  | 'too_large'
  | 'unreadable';

export type CloneDocResult =
  | { ok: true; text: string; sizeBytes: number; mtime: Date; truncated: boolean }
  | { ok: false; reason: CloneDocFailReason };

export interface ReadCloneDocOptions {
  maxBytes: number;
  /** strict: over maxBytes -> too_large. prefix: keep the first maxBytes bytes. */
  mode: 'strict' | 'prefix';
  skipDirNames?: readonly string[];
}

const toPosix = (p: string): string => p.split(sep).join('/');

/** Is `real` strictly inside `realRoot`? Returns the clone-relative path or null. */
function insideRoot(realRoot: string, real: string): string | null {
  const rel = relative(realRoot, real);
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return null;
  return rel;
}

function hasSkippedSegment(relPath: string, skip: readonly string[]): boolean {
  return relPath.split(/[\\/]+/).some((seg) => skip.includes(seg));
}

export async function cloneExists(cloneRoot: string): Promise<boolean> {
  try {
    return (await stat(cloneRoot)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Iterative walk over a clone: metadata only, never file bodies. Skipped
 * directories are not entered; symlinked directories are not followed. A
 * symlinked file is listed only when its target is a regular file inside the
 * clone and has no skipped path segment (AC-2, EC-8).
 */
export async function walkCloneFiles(
  cloneRoot: string,
  opts: { skipDirNames?: readonly string[] } = {},
): Promise<CloneFileMeta[]> {
  const skip = opts.skipDirNames ?? DEFAULT_SKIP_DIR_NAMES;
  let realRoot: string;
  try {
    realRoot = await realpath(cloneRoot);
  } catch {
    return [];
  }
  const out: CloneFileMeta[] = [];
  const stack: string[] = [realRoot];
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const abs = join(dir, entry.name);
      try {
        if (entry.isDirectory()) {
          if (!skip.includes(entry.name)) stack.push(abs);
        } else if (entry.isFile()) {
          const info = await lstat(abs);
          out.push({ rel: toPosix(relative(realRoot, abs)), sizeBytes: info.size, mtime: info.mtime });
        } else if (entry.isSymbolicLink()) {
          const real = await realpath(abs);
          const inner = insideRoot(realRoot, real);
          if (inner === null || hasSkippedSegment(inner, skip)) continue;
          const info = await stat(real);
          if (!info.isFile()) continue;
          out.push({ rel: toPosix(relative(realRoot, abs)), sizeBytes: info.size, mtime: info.mtime });
        }
      } catch {
        // vanished or broken entry: skip it
      }
    }
  }
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

/** Cut a byte prefix back to the last complete UTF-8 character. */
function trimToCharBoundary(buf: Buffer): Buffer {
  let i = buf.length - 1;
  let back = 0;
  while (i >= 0 && back < 4 && ((buf[i] as number) & 0xc0) === 0x80) {
    i--;
    back++;
  }
  if (i < 0) return buf.subarray(0, 0);
  const lead = buf[i] as number;
  const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
  return buf.length - i >= need ? buf : buf.subarray(0, i);
}

/**
 * Guarded read of one document from a clone. Checks on the resolved target,
 * open with O_NOFOLLOW (lstat right before open where Node lacks it), fstat on
 * the handle, byte cap enforced during the read. Residual TOCTOU on parent
 * directories is accepted (plan, Risks).
 */
export async function readCloneDoc(
  cloneRoot: string,
  rel: string,
  opts: ReadCloneDocOptions,
): Promise<CloneDocResult> {
  const skip = opts.skipDirNames ?? DEFAULT_SKIP_DIR_NAMES;
  if (!rel || isAbsolute(rel) || rel.includes('\0') || /^[\\/]/.test(rel)) {
    return { ok: false, reason: 'outside_repo' };
  }
  let realRoot: string;
  try {
    realRoot = await realpath(cloneRoot);
  } catch {
    return { ok: false, reason: 'clone_missing' };
  }
  let real: string;
  try {
    real = await realpath(resolve(realRoot, rel));
  } catch {
    return { ok: false, reason: 'not_found' };
  }
  const inner = insideRoot(realRoot, real);
  if (inner === null) return { ok: false, reason: 'outside_repo' };
  if (hasSkippedSegment(inner, skip)) return { ok: false, reason: 'not_allowed' };

  try {
    if (constants.O_NOFOLLOW === undefined) {
      if ((await lstat(real)).isSymbolicLink()) return { ok: false, reason: 'not_allowed' };
    }
    const handle = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const info = await handle.stat();
      if (!info.isFile()) return { ok: false, reason: 'not_allowed' };
      if (opts.mode === 'strict' && info.size > opts.maxBytes) {
        return { ok: false, reason: 'too_large' };
      }
      const cap = opts.maxBytes + 1;
      const buf = Buffer.alloc(cap);
      let total = 0;
      while (total < cap) {
        const { bytesRead } = await handle.read(buf, total, cap - total, total);
        if (bytesRead === 0) break;
        total += bytesRead;
      }
      const over = total > opts.maxBytes;
      if (over && opts.mode === 'strict') return { ok: false, reason: 'too_large' };
      let bytes: Buffer = buf.subarray(0, Math.min(total, opts.maxBytes));
      if (over) bytes = trimToCharBoundary(bytes);
      if (bytes.includes(0)) return { ok: false, reason: 'unreadable' };
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        return { ok: false, reason: 'unreadable' };
      }
      return { ok: true, text, sizeBytes: info.size, mtime: info.mtime, truncated: over };
    } finally {
      await handle.close();
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { ok: false, reason: 'not_found' };
    if (code === 'ELOOP') return { ok: false, reason: 'not_allowed' };
    return { ok: false, reason: 'unreadable' };
  }
}
