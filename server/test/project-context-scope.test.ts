import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

/**
 * Scope guard: only the review run executor injects Project Context into review
 * prompts, and the PR Brief (L05 homework, spec 2026-12-08-pr-brief AC-34) reads
 * the same attached docs as facts. CI and MCP are non-goals, so nothing else may
 * mention the service / `projectDocs` / `resolveForAgent`, and the executor
 * writes only `source: 'local'`.
 */

const serverRoot = resolve(__dirname, '..');
const roots = [join(serverRoot, 'src'), join(serverRoot, '..', 'mcp-server', 'src')];
const ALLOWED = (rel: string) =>
  rel === `src${sep}modules${sep}reviews${sep}run-executor.ts` ||
  rel.startsWith(`src${sep}modules${sep}project-context${sep}`) ||
  rel.startsWith(`src${sep}modules${sep}brief${sep}`);

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === 'node_modules' || name === 'vendor') continue;
      walk(p, out);
    } else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe('project context scope', () => {
  it('only the run executor and the project-context module use the injection API', () => {
    const offenders: string[] = [];
    for (const root of roots) {
      for (const file of walk(root)) {
        const rel = relative(serverRoot, file);
        if (ALLOWED(rel)) continue;
        if (/ProjectContextService|projectDocs|resolveForAgent/.test(readFileSync(file, 'utf8'))) offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("run-executor writes only source: 'local'", () => {
    const src = readFileSync(join(serverRoot, 'src/modules/reviews/run-executor.ts'), 'utf8');
    const sources = [...src.matchAll(/source:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(sources.length).toBeGreaterThan(0);
    expect(new Set(sources)).toEqual(new Set(['local']));
  });
});
