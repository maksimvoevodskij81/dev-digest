import { describe, it, expect } from 'vitest';
import { DEFAULT_PROJECT_CONTEXT_ROOTS as D } from '../src/modules/project-context/constants.js';
import {
  applyBudget,
  buildDocList,
  classifyDoc,
  countUsedByAgents,
  globToRegExp,
  isExcludedPath,
  matchesRoots,
  nextOwnerSet,
  notInRepo,
  orderAndDedupe,
  projectContextLogLine,
  validateRoots,
} from '../src/modules/project-context/helpers.js';

const roots = [...D];

describe('roots and globs', () => {
  it('default glob matches specs/docs/insights .md only', () => {
    for (const p of ['a/b/specs/x.md', 'docs/y.md', 'insights/z.md']) expect(matchesRoots(p, roots)).toBe(true);
    expect(matchesRoots('src/readme.md', roots)).toBe(false);
    expect(matchesRoots('docs/y.txt', roots)).toBe(false);
  });
  it('custom root **/* still matches only .md (case-insensitive)', () => {
    expect(matchesRoots('x/a.md', ['**/*'])).toBe(true);
    expect(matchesRoots('x/A.MD', ['**/*'])).toBe(true);
    expect(matchesRoots('x/a.ts', ['**/*'])).toBe(false);
  });
  it('throws on unsupported syntax and names the bad root', () => {
    expect(() => globToRegExp('docs/[ab].md')).toThrow('unsupported glob syntax');
    for (const g of ['!a', 'a(b)', '+(a)', '@(a)', 'a{b']) expect(() => globToRegExp(g)).toThrow();
    expect(() => validateRoots([...roots, 'docs/[ab].md'])).toThrow('docs/[ab].md');
    expect(() => validateRoots(roots)).not.toThrow();
  });
  it('isExcludedPath', () => {
    expect(isExcludedPath('docs/node_modules/a.md')).toBe(true);
    expect(isExcludedPath('.git/x.md')).toBe(true);
    expect(isExcludedPath('../x.md')).toBe(true);
    expect(isExcludedPath('docs/a.md')).toBe(false);
  });
});

describe('classifyDoc (nearest matching root)', () => {
  // A plain 'adr/**/*.md' is root-anchored and cannot match docs/adr/x.md, so use '**/adr/**/*.md'.
  const both = [...D, '**/adr/**/*.md'];
  it('maps default anchors', () => {
    expect(classifyDoc('specs/x.md', roots)?.type).toBe('spec');
    expect(classifyDoc('a/docs/x.md', roots)?.type).toBe('doc');
    expect(classifyDoc('insights/x.md', roots)?.type).toBe('insight');
    expect(classifyDoc('src/x.md', roots)).toBeNull();
  });
  it('custom root gives other; deepest anchor wins', () => {
    expect(classifyDoc('adr/x.md', ['adr/**/*.md'])?.type).toBe('other');
    expect(classifyDoc('adr/docs/x.md', both)?.type).toBe('doc');
    expect(classifyDoc('docs/adr/x.md', both)?.type).toBe('other');
    expect(classifyDoc('docs/specs/x.md', both)?.type).toBe('spec');
  });
});

describe('buildDocList', () => {
  it('caps at 1000 sorted and flags truncated', () => {
    const files = Array.from({ length: 1001 }, (_, i) => ({ rel: `docs/${String(1000 - i).padStart(4, '0')}.md` }));
    const r = buildDocList(files, roots, 1000);
    expect(r.docs).toHaveLength(1000);
    expect(r.truncated).toBe(true);
    expect(r.docs[0]!.file.rel).toBe('docs/0000.md');
    expect(buildDocList(files.slice(0, 3), roots, 1000).truncated).toBe(false);
  });
});

describe('orderAndDedupe', () => {
  it('keeps the first origin: agent over skill, skills in order', () => {
    const r = orderAndDedupe({ id: 'a', name: 'A', paths: ['docs/1.md'] }, [
      { id: 's1', name: 'S1', paths: ['docs/1.md', 'docs/2.md'] },
      { id: 's2', name: 'S2', paths: ['docs/2.md', 'docs/3.md'] },
    ]);
    expect(r.map((x) => [x.path, x.origin.id])).toEqual([
      ['docs/1.md', 'a'],
      ['docs/2.md', 's1'],
      ['docs/3.md', 's2'],
    ]);
  });
});

describe('applyBudget', () => {
  it('skips the first doc that would pass 16000 and all later ones', () => {
    const r = applyBudget(
      [
        { id: 1, tokens: 10000 },
        { id: 2, tokens: 7000 },
        { id: 3, tokens: 100 },
      ],
      16000,
    );
    expect(r.kept.map((x) => x.id)).toEqual([1]);
    expect(r.overBudget.map((x) => x.id)).toEqual([2, 3]);
  });
  it('exactly the budget is kept', () => {
    expect(applyBudget([{ tokens: 16000 }], 16000).kept).toHaveLength(1);
  });
});

describe('countUsedByAgents', () => {
  const links = [{ agentId: 'B', skillId: 's1' }];
  it('direct + enabled skill = 2; same agent twice = 1; disabled skill not counted', () => {
    const att = [
      { ownerKind: 'agent' as const, ownerId: 'A', path: 'p.md' },
      { ownerKind: 'skill' as const, ownerId: 's1', path: 'p.md' },
      { ownerKind: 'skill' as const, ownerId: 'off', path: 'q.md' },
    ];
    const m = countUsedByAgents(att, links);
    expect(m.get('p.md')).toBe(2);
    expect(m.has('q.md')).toBe(false);
    const dup = [
      { ownerKind: 'agent' as const, ownerId: 'B', path: 'p.md' },
      { ownerKind: 'skill' as const, ownerId: 's1', path: 'p.md' },
    ];
    expect(countUsedByAgents(dup, links).get('p.md')).toBe(1);
  });
});

describe('notInRepo / nextOwnerSet', () => {
  it('notInRepo returns unlisted paths', () => {
    expect(notInRepo(['a.md', 'b.md'], ['a.md'])).toEqual(['b.md']);
  });
  it('keeps a not-listed attached path unless detached', () => {
    const listed = ['docs/a.md', 'docs/b.md'];
    expect(nextOwnerSet(['old.md', 'docs/a.md'], listed, ['docs/b.md'], [])).toEqual({
      add: ['docs/b.md'],
      remove: ['docs/a.md'],
    });
    expect(nextOwnerSet(['old.md'], listed, [], ['old.md'])).toEqual({ add: [], remove: ['old.md'] });
  });
});

describe('projectContextLogLine', () => {
  it('formats counts, zeros and suffix', () => {
    expect(projectContextLogLine({ attached: 2, skipped: 1, tokens: 1234 })).toBe(
      'project context: 2 attached, 1 skipped (1234 tokens)',
    );
    expect(projectContextLogLine({ attached: 0, skipped: 0, tokens: 0 })).toBe(
      'project context: 0 attached, 0 skipped (0 tokens)',
    );
    expect(projectContextLogLine({ attached: 0, skipped: 0, tokens: 0, note: 'resolve failed: boom' })).toBe(
      'project context: 0 attached, 0 skipped (0 tokens) - resolve failed: boom',
    );
  });
});
