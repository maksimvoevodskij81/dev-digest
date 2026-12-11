import { describe, expect, it, vi } from 'vitest';
import type { ResolvedProjectDoc } from '@devdigest/shared/contracts/project-context.js';
import { collectBriefSpecs, type ProjectDocsResolver } from '../src/modules/brief/specs.js';

const repo = { id: 'r1', clonePath: '/tmp/clone' };

function doc(path: string, origin: { kind: 'agent' | 'skill'; id: string; name: string }, over: Partial<ResolvedProjectDoc> = {}): ResolvedProjectDoc {
  return { path, type: 'spec', origin, status: 'attached', reason: null, tokens: 10, text: 'x', ...over } as ResolvedProjectDoc;
}
const A = { kind: 'agent', id: 'a', name: 'A' } as const;
const B = { kind: 'agent', id: 'b', name: 'B' } as const;

function stub(map: Record<string, ResolvedProjectDoc[]>) {
  const fn = vi.fn(async (_ws: string, agentId: string) => map[agentId] ?? []);
  const resolver: ProjectDocsResolver = { resolveForAgent: fn };
  return { fn, resolver };
}

describe('collectBriefSpecs', () => {
  it('passes { budget: null } on every call (AC-34)', async () => {
    const { fn, resolver } = stub({});
    const log = { warn: vi.fn() };
    await collectBriefSpecs({ ws: 'w', repo, agents: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], resolver, log });
    expect(fn).toHaveBeenCalledTimes(2);
    for (const call of fn.mock.calls) expect(call[3]).toEqual({ budget: null });
  });

  it('dedupes by path, first wins, agents sorted by name then id', async () => {
    const { fn, resolver } = stub({
      a: [doc('docs/x.md', A)],
      b: [doc('docs/x.md', B), doc('docs/y.md', B)],
    });
    const r = await collectBriefSpecs({ ws: 'w', repo, agents: [{ id: 'b', name: 'B' }, { id: 'a', name: 'A' }], resolver, log: { warn: vi.fn() } });
    expect(fn.mock.calls.map((c) => c[1])).toEqual(['a', 'b']);
    expect(r.docs.map((d) => d.path)).toEqual(['docs/x.md', 'docs/y.md']);
    expect(r.docs[0]!.origin.id).toBe('a');
  });

  it('breaks name ties by id', async () => {
    const { fn, resolver } = stub({});
    await collectBriefSpecs({ ws: 'w', repo, agents: [{ id: 'z', name: 'N' }, { id: 'c', name: 'N' }], resolver, log: { warn: vi.fn() } });
    expect(fn.mock.calls.map((c) => c[1])).toEqual(['c', 'z']);
  });

  it('keeps resolve order incl. skill-origin docs and skip reasons (AC-34a)', async () => {
    const skill = { kind: 'skill', id: 's', name: 'S' } as const;
    const { resolver } = stub({
      a: [doc('d1.md', A), doc('s1.md', skill), doc('gone.md', A, { status: 'skipped', reason: 'not_found', tokens: 0, text: null })],
    });
    const r = await collectBriefSpecs({ ws: 'w', repo, agents: [{ id: 'a', name: 'A' }], resolver, log: { warn: vi.fn() } });
    expect(r.docs.map((d) => d.path)).toEqual(['d1.md', 's1.md', 'gone.md']);
    expect(r.docs[1]!.origin.kind).toBe('skill');
    expect(r.docs[2]).toMatchObject({ status: 'skipped', reason: 'not_found' });
  });

  it('a resolver throw gives available:false and one warn (AC-35)', async () => {
    const log = { warn: vi.fn() };
    const resolver: ProjectDocsResolver = { resolveForAgent: vi.fn().mockRejectedValue(new Error('boom')) };
    const r = await collectBriefSpecs({ ws: 'w', repo, agents: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], resolver, log });
    expect(r).toEqual({ available: false, docs: [] });
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('zero agents gives available:true, docs:[]', async () => {
    const { fn, resolver } = stub({});
    const r = await collectBriefSpecs({ ws: 'w', repo, agents: [], resolver, log: { warn: vi.fn() } });
    expect(r).toEqual({ available: true, docs: [] });
    expect(fn).not.toHaveBeenCalled();
  });
});
