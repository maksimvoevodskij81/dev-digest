import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Container } from '../src/platform/container.js';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import type { ProjectContextRepository } from '../src/modules/project-context/repository.js';

const WS = 'ws-1';
const PATHS = ['docs/a.md', 'docs/b.md', 'docs/c.md', 'docs/missing.md'];

let dir: string;

function build() {
  const repo = {
    listByOwner: vi.fn(async (_ws: string, k: string) =>
      k === 'agent' ? PATHS.map((path) => ({ path })) : [],
    ),
  };
  const container = {
    config: { projectContextRoots: null },
    // 1 char = 1 token, so the file sizes below are the token counts
    tokenizer: { count: (t: string) => t.length },
    agentsRepo: {
      getById: vi.fn(async (_ws: string, id: string) => ({ id, name: 'Agent' })),
      linkedSkills: vi.fn(async () => []),
    },
  } as unknown as Container;
  return new ProjectContextService(container, repo as unknown as ProjectContextRepository);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pc-budget-'));
  await mkdir(join(dir, 'docs'), { recursive: true });
  await writeFile(join(dir, 'docs/a.md'), 'a'.repeat(9000));
  await writeFile(join(dir, 'docs/b.md'), 'b'.repeat(7001));
  await writeFile(join(dir, 'docs/c.md'), 'c'.repeat(1000));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const view = (r: { path: string; status: string; reason: string | null }[]) =>
  r.map((d) => [d.path, d.status, d.reason]);

describe('resolveForAgent budget option', () => {
  const repoRef = () => ({ id: 'r', clonePath: dir });

  it('default: 2nd and 3rd are over_budget, not_found stays', async () => {
    const r = await build().resolveForAgent(WS, 'agent-1', repoRef());
    expect(view(r)).toEqual([
      ['docs/a.md', 'attached', null],
      ['docs/b.md', 'skipped', 'over_budget'],
      ['docs/c.md', 'skipped', 'over_budget'],
      ['docs/missing.md', 'skipped', 'not_found'],
    ]);
  });

  it('budget: null keeps order, attaches all, not_found stays', async () => {
    const r = await build().resolveForAgent(WS, 'agent-1', repoRef(), { budget: null });
    expect(view(r)).toEqual([
      ['docs/a.md', 'attached', null],
      ['docs/b.md', 'attached', null],
      ['docs/c.md', 'attached', null],
      ['docs/missing.md', 'skipped', 'not_found'],
    ]);
    expect(r.map((d) => d.tokens)).toEqual([9000, 7001, 1000, 0]);
  });

  it('explicit undefined equals the default; a number is a custom budget', async () => {
    const svc = build();
    const d = await svc.resolveForAgent(WS, 'agent-1', repoRef());
    expect(await svc.resolveForAgent(WS, 'agent-1', repoRef(), { budget: undefined })).toEqual(d);
    const r = await svc.resolveForAgent(WS, 'agent-1', repoRef(), { budget: 17001 });
    expect(view(r).map((x) => x[1])).toEqual(['attached', 'attached', 'attached', 'skipped']);
  });
});
