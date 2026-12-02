// Shared helpers for the PreToolUse guard hooks in this folder.
import path from 'node:path';

const WIN = process.platform === 'win32';

/** On Windows, turn MSYS/git-bash paths (`/c/dev/x`) into `C:/dev/x`. */
export function fromMsys(p) {
  if (!WIN || typeof p !== 'string') return p;
  const m = /^\/([a-zA-Z])(\/.*)?$/.exec(p);
  return m ? `${m[1].toUpperCase()}:${m[2] ?? '/'}` : p;
}

/** Project root: CLAUDE_PROJECT_DIR when set, else the hook payload's cwd. */
export function projectRoot(payload) {
  return path.resolve(fromMsys(process.env.CLAUDE_PROJECT_DIR || payload?.cwd || process.cwd()));
}

/**
 * Path of `file` relative to `root`, with forward slashes, in its original case
 * (callers match case-insensitively: Windows paths are case-insensitive).
 * Returns null when the file resolves outside the project (incl. `..` traversal).
 */
export function relToRoot(root, file) {
  if (typeof file !== 'string' || !file.trim()) return null;
  const abs = path.resolve(root, fromMsys(file));
  const rel = path.relative(root, abs).replace(/\\/g, '/');
  if (!rel || rel.startsWith('../') || rel === '..' || path.isAbsolute(rel)) return null;
  return rel;
}

/** Read the hook payload from stdin, run `decide(payload)`, block with exit 2 on a reason. */
export function runHook(decide, label) {
  let input = '';
  process.stdin.on('data', (d) => (input += d));
  process.stdin.on('end', () => {
    let payload = null;
    try { payload = JSON.parse(input); } catch { /* handled below */ }
    let reason;
    if (!payload || typeof payload !== 'object' || !payload.tool_name) {
      reason = 'unreadable hook payload (fail closed)';
    } else {
      try { reason = decide(payload); } catch (e) { reason = `guard error: ${e.message}`; }
    }
    if (reason) {
      process.stderr.write(`Blocked by ${label}: ${reason}.`);
      process.exit(2);
    }
    process.exit(0);
  });
}
