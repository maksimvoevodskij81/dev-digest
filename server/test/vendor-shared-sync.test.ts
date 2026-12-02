import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * `@devdigest/shared` lives in two copies (server + client). A contract change must land in
 * BOTH copies in the same commit, or server and client types drift silently (typecheck passes
 * on each side, runtime disagrees). This test is the guard for that rule (see AGENTS.md).
 */
const here = dirname(fileURLToPath(import.meta.url));
const SERVER = join(here, '..', 'src', 'vendor', 'shared');
const CLIENT = join(here, '..', '..', 'client', 'src', 'vendor', 'shared');

/** Files allowed to differ. Keep this list short and explain every entry. */
const ALLOWED_DRIFT: Record<string, string> = {
  // Server-only adapter ports (git, llm, web fetch...); the client never imports them.
  'adapters.ts': 'server-only ports',
  // Drift inherited from the course starter (present before L03); not used by the client UI.
  // Remove an entry once the two copies are re-synced.
  'contracts/eval-ci.ts': 'starter drift',
  'contracts/knowledge.ts': 'starter drift',
  'contracts/productionize.ts': 'starter drift',
  'contracts/trace.ts': 'starter drift',
};

function listFiles(root: string, dir = root): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(root, full) : [relative(root, full).replace(/\\/g, '/')];
  });
}

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

describe('vendor/shared copies stay in sync', () => {
  const serverFiles = listFiles(SERVER).sort();
  const clientFiles = listFiles(CLIENT).sort();

  it('both copies contain the same set of files', () => {
    // protects against a new contract added to only one package
    expect(clientFiles).toEqual(serverFiles);
  });

  it.each(serverFiles.filter((f) => !(f in ALLOWED_DRIFT)))('%s is identical in server and client', (file) => {
    // protects against editing a shared contract in one copy only
    expect(read(join(CLIENT, file))).toBe(read(join(SERVER, file)));
  });

  it('every allowed-drift entry still exists (no stale exceptions)', () => {
    // protects the exception list from silently outliving the file it excuses
    for (const file of Object.keys(ALLOWED_DRIFT)) expect(serverFiles).toContain(file);
  });
});
