import type { ProjectDocType } from '@devdigest/shared/contracts/project-context.js';
import { PROJECT_CONTEXT_LOG_PREFIX, SKIP_DIR_NAMES } from './constants.js';

/** Pure rules for project context. No I/O, no Container (onion ring 1). */

const ANCHOR_TYPES: Record<string, ProjectDocType> = { specs: 'spec', docs: 'doc', insights: 'insight' };
const FORBIDDEN_GLOB_CHARS = new Set(['[', ']', '!', '(', ')', '+', '@', '^', '$', '\\', '|']);

function unsupported(glob: string, why: string): Error {
  return new Error(`unsupported glob syntax: ${why} in "${glob}"`);
}

/** Translate glob text into a regex source. */
function translate(glob: string, src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (FORBIDDEN_GLOB_CHARS.has(c)) throw unsupported(glob, `'${c}'`);
    if (c === '*') {
      if (src[i + 1] === '*') {
        if (src[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 3;
        } else {
          out += '.*';
          i += 2;
        }
        continue;
      }
      out += '[^/]*';
    } else if (c === '?') {
      out += '[^/]';
    } else if (c === '{') {
      const end = src.indexOf('}', i);
      if (end < 0) throw unsupported(glob, 'unclosed {');
      const inner = src.slice(i + 1, end);
      if (inner.includes('{')) throw unsupported(glob, 'nested {');
      out += `(?:${inner
        .split(',')
        .map((alt) => translate(glob, alt))
        .join('|')})`;
      i = end + 1;
      continue;
    } else if (c === '}') {
      throw unsupported(glob, "unmatched '}'");
    } else {
      out += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    }
    i += 1;
  }
  return out;
}

/** Supports `**`, `*`, `?`, `{a,b}`. Throws on any other glob syntax. */
export function globToRegExp(glob: string): RegExp {
  return new RegExp(`^${translate(glob, glob)}$`);
}

/** Compiles every root; throws with the bad root named. */
export function validateRoots(roots: readonly string[]): void {
  for (const root of roots) {
    try {
      globToRegExp(root);
    } catch (e) {
      throw new Error(`invalid project context root "${root}": ${(e as Error).message}`);
    }
  }
}

const isMarkdown = (rel: string): boolean => rel.toLowerCase().endsWith('.md');

/** Document = matches at least one root AND has a `.md` extension. */
export function matchesRoots(rel: string, roots: readonly string[]): boolean {
  return isMarkdown(rel) && roots.some((r) => globToRegExp(r).test(rel));
}

/** Any segment `.git` / `node_modules`, or a `..` segment. */
export function isExcludedPath(rel: string): boolean {
  return rel.split(/[\\/]+/).some((seg) => seg === '..' || SKIP_DIR_NAMES.includes(seg));
}

/** Literal (and all-literal brace-set) directory segments of a root. */
function rootAnchors(root: string): string[] {
  const segs = root.split('/');
  segs.pop(); // last segment is the file pattern
  const anchors: string[] = [];
  for (const seg of segs) {
    const brace = /^\{([^{}]*)\}$/.exec(seg);
    const alts = brace ? brace[1]!.split(',') : [seg];
    if (alts.every((a) => a.length > 0 && !/[*?{}]/.test(a))) anchors.push(...alts);
  }
  return anchors;
}

/** Nearest matching root wins (AC-4, AC-5). `null` = not a document. */
export function classifyDoc(
  rel: string,
  roots: readonly string[],
): { type: ProjectDocType; root: string } | null {
  if (isExcludedPath(rel) || !isMarkdown(rel)) return null;
  const dirs = rel.split('/').slice(0, -1);
  let best: { depth: number; type: ProjectDocType; root: string } | null = null;
  for (const root of roots) {
    if (!globToRegExp(root).test(rel)) continue;
    const anchors = rootAnchors(root);
    let depth = -1;
    let anchor: string | undefined;
    dirs.forEach((d, idx) => {
      if (anchors.includes(d)) {
        depth = idx;
        anchor = d;
      }
    });
    const type: ProjectDocType = (anchor && ANCHOR_TYPES[anchor]) || 'other';
    if (!best || depth > best.depth) best = { depth, type, root };
  }
  return best && { type: best.type, root: best.root };
}

/** Filter to documents, sort by path, cap (NF-5). */
export function buildDocList<T extends { rel: string }>(
  files: readonly T[],
  roots: readonly string[],
  cap: number,
): { docs: { file: T; type: ProjectDocType }[]; truncated: boolean } {
  const all: { file: T; type: ProjectDocType }[] = [];
  for (const file of files) {
    const c = classifyDoc(file.rel, roots);
    if (c) all.push({ file, type: c.type });
  }
  all.sort((a, b) => (a.file.rel < b.file.rel ? -1 : a.file.rel > b.file.rel ? 1 : 0));
  return { docs: all.slice(0, cap), truncated: all.length > cap };
}

export interface DocOrigin {
  kind: 'agent' | 'skill';
  id: string;
  name: string;
}

/** Agent paths first, then skills in the given (link) order; first occurrence wins (AC-25). */
export function orderAndDedupe(
  agent: { id: string; name: string; paths: readonly string[] },
  skills: readonly { id: string; name: string; paths: readonly string[] }[],
): { path: string; origin: DocOrigin }[] {
  const seen = new Set<string>();
  const out: { path: string; origin: DocOrigin }[] = [];
  const add = (paths: readonly string[], origin: DocOrigin): void => {
    for (const path of paths) {
      if (seen.has(path)) continue;
      seen.add(path);
      out.push({ path, origin });
    }
  };
  add(agent.paths, { kind: 'agent', id: agent.id, name: agent.name });
  for (const s of skills) add(s.paths, { kind: 'skill', id: s.id, name: s.name });
  return out;
}

/** Stop semantics (AC-30): the first doc that would pass the budget and all later ones are over. */
export function applyBudget<T extends { tokens: number }>(
  candidates: readonly T[],
  budget: number,
): { kept: T[]; overBudget: T[] } {
  const kept: T[] = [];
  const overBudget: T[] = [];
  let sum = 0;
  let stopped = false;
  for (const c of candidates) {
    if (!stopped && sum + c.tokens > budget) stopped = true;
    if (stopped) overBudget.push(c);
    else {
      sum += c.tokens;
      kept.push(c);
    }
  }
  return { kept, overBudget };
}

/** Distinct agents per path: direct, or through an enabled linked skill (AC-12). */
export function countUsedByAgents(
  attachments: readonly { ownerKind: 'agent' | 'skill'; ownerId: string; path: string }[],
  enabledLinks: readonly { agentId: string; skillId: string }[],
): Map<string, number> {
  const agentsByPath = new Map<string, Set<string>>();
  const add = (path: string, agentId: string): void => {
    let set = agentsByPath.get(path);
    if (!set) agentsByPath.set(path, (set = new Set()));
    set.add(agentId);
  };
  for (const a of attachments) {
    if (a.ownerKind === 'agent') add(a.path, a.ownerId);
    else for (const l of enabledLinks) if (l.skillId === a.ownerId) add(a.path, l.agentId);
  }
  return new Map([...agentsByPath].map(([p, s]) => [p, s.size]));
}

/** Attached paths that are not listed for the repo (AC-21). */
export function notInRepo(paths: readonly string[], listed: Iterable<string>): string[] {
  const set = new Set(listed);
  return paths.filter((p) => !set.has(p));
}

/**
 * Editor save: new = (current minus listed) + (paths inside listed), minus detach.
 * Attachments outside the repo's list stay unless detached (AC-17, AC-19, AC-21).
 */
export function nextOwnerSet(
  current: readonly string[],
  listed: Iterable<string>,
  paths: readonly string[],
  detach: readonly string[],
): { add: string[]; remove: string[] } {
  const L = new Set(listed);
  const C = new Set(current);
  const next = new Set<string>();
  for (const p of C) if (!L.has(p)) next.add(p);
  for (const p of paths) if (L.has(p)) next.add(p);
  for (const p of detach) next.delete(p);
  return {
    add: [...next].filter((p) => !C.has(p)).sort(),
    remove: [...C].filter((p) => !next.has(p)).sort(),
  };
}

/** Always counted, zeros included (AC-33). `note` becomes a ` - <note>` suffix. */
export function projectContextLogLine(summary: {
  attached: number;
  skipped: number;
  tokens: number;
  note?: string;
}): string {
  const base = `${PROJECT_CONTEXT_LOG_PREFIX}: ${summary.attached} attached, ${summary.skipped} skipped (${summary.tokens} tokens)`;
  return summary.note ? `${base} - ${summary.note}` : base;
}
