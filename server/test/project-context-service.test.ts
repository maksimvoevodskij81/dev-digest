import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/platform/config.js';
import { ConfigError, NotFoundError, ValidationError } from '../src/platform/errors.js';
import type { Container } from '../src/platform/container.js';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import type { ProjectContextRepository } from '../src/modules/project-context/repository.js';
import * as cloneDocs from '../src/platform/clone-docs.js';

const WS = 'ws-1';
const OTHER_WS = 'ws-2';
const REPO = 'repo-1';

type Att = { ownerKind: 'agent' | 'skill'; agentId: string | null; skillId: string | null; path: string };

class FakeTokenizer {
  count = vi.fn((t: string) => Math.ceil(t.length / 3));
}

interface Setup {
  clone: string | null;
  roots?: string[] | null;
  attachments?: Att[];
  skills?: { id: string; name: string; enabled: boolean; workspaceId: string }[];
}

function build(o: Setup) {
  const atts: Att[] = [...(o.attachments ?? [])];
  const owners: Record<string, { ws: string; name: string }> = {
    'agent-1': { ws: WS, name: 'Agent One' },
    'agent-x': { ws: OTHER_WS, name: 'Foreign' },
    'skill-1': { ws: WS, name: 'Skill One' },
    'skill-2': { ws: WS, name: 'Skill Two' },
  };
  const ownerOf = (a: Att) => (a.ownerKind === 'agent' ? a.agentId : a.skillId)!;
  const repo = {
    getRepo: vi.fn(async (ws: string, id: string) =>
      ws === WS && id === REPO ? { id: REPO, owner: 'o', name: 'n', clonePath: o.clone } : undefined,
    ),
    ownerExists: vi.fn(async (ws: string, _k: string, id: string) => owners[id]?.ws === ws),
    listByOwner: vi.fn(async (_ws: string, k: string, id: string) =>
      atts.filter((a) => a.ownerKind === k && ownerOf(a) === id).sort((a, b) => (a.path < b.path ? -1 : 1)),
    ),
    listAll: vi.fn(async () => atts),
    enabledSkillLinks: vi.fn(async () => [{ agentId: 'agent-1', skillId: 'skill-1', order: 0 }]),
    ownersForPath: vi.fn(async (_ws: string, path: string) =>
      atts
        .filter((a) => a.path === path)
        .map((a) => ({ kind: a.ownerKind, id: ownerOf(a), name: owners[ownerOf(a)]!.name })),
    ),
    applyOwnerChange: vi.fn(
      async (_ws: string, k: 'agent' | 'skill', id: string, c: { add: string[]; remove: string[] }) => {
        for (const p of c.remove) {
          const i = atts.findIndex((a) => a.ownerKind === k && ownerOf(a) === id && a.path === p);
          if (i >= 0) atts.splice(i, 1);
        }
        for (const p of c.add) {
          atts.push({ ownerKind: k, agentId: k === 'agent' ? id : null, skillId: k === 'skill' ? id : null, path: p });
        }
        return { inserted: c.add.length, deleted: c.remove.length };
      },
    ),
    setOne: vi.fn(async (_ws: string, k: 'agent' | 'skill', id: string, path: string, on: boolean) => {
      const i = atts.findIndex((a) => a.ownerKind === k && ownerOf(a) === id && a.path === path);
      if (on && i < 0) atts.push({ ownerKind: k, agentId: k === 'agent' ? id : null, skillId: k === 'skill' ? id : null, path });
      if (!on && i >= 0) atts.splice(i, 1);
      return true;
    }),
  };
  const tokenizer = new FakeTokenizer();
  const agentsRepo = {
    getById: vi.fn(async (ws: string, id: string) =>
      owners[id]?.ws === ws && id.startsWith('agent') ? { id, name: owners[id]!.name } : undefined,
    ),
    linkedSkills: vi.fn(async () => (o.skills ?? []).map((s, i) => ({ skill: s, order: i }))),
    update: vi.fn(),
  };
  const git = new Proxy(
    {},
    {
      get: () => {
        throw new Error('git port must not be touched');
      },
    },
  );
  const container = {
    db: { transaction: async (cb: (tx: unknown) => unknown) => cb({}) },
    config: { projectContextRoots: o.roots === undefined ? null : o.roots },
    tokenizer,
    agentsRepo,
    git,
  } as unknown as Container;
  const svc = new ProjectContextService(container, repo as unknown as ProjectContextRepository);
  return { svc, repo, atts, tokenizer, agentsRepo };
}

let dir: string;
const put = async (rel: string, text: string | Buffer) => {
  await mkdir(join(dir, rel, '..'), { recursive: true });
  await writeFile(join(dir, rel), text);
};

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pc-svc-'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const att = (k: 'agent' | 'skill', id: string, path: string): Att => ({
  ownerKind: k,
  agentId: k === 'agent' ? id : null,
  skillId: k === 'skill' ? id : null,
  path,
});

describe('config', () => {
  it('parses PROJECT_CONTEXT_ROOTS as a JSON array, brace commas survive', () => {
    expect(loadConfig({ PROJECT_CONTEXT_ROOTS: '["adr/**/*.md"]' }).projectContextRoots).toEqual(['adr/**/*.md']);
    const g = '**/{specs,docs,insights}/**/*.md';
    expect(loadConfig({ PROJECT_CONTEXT_ROOTS: JSON.stringify([g, 'adr/**/*.md']) }).projectContextRoots).toEqual([
      g,
      'adr/**/*.md',
    ]);
    expect(loadConfig({}).projectContextRoots).toBeNull();
  });
  it('rejects non-JSON and wrong shapes', () => {
    expect(() => loadConfig({ PROJECT_CONTEXT_ROOTS: 'adr/**' })).toThrow(/PROJECT_CONTEXT_ROOTS/);
    expect(() => loadConfig({ PROJECT_CONTEXT_ROOTS: '[]' })).toThrow(/PROJECT_CONTEXT_ROOTS/);
    expect(() => loadConfig({ PROJECT_CONTEXT_ROOTS: '[1]' })).toThrow(/PROJECT_CONTEXT_ROOTS/);
  });
  it('a bad glob is a ConfigError naming it', async () => {
    const { svc } = build({ clone: dir, roots: ['docs/[ab].md'] });
    await expect(svc.listDocs(WS, REPO)).rejects.toBeInstanceOf(ConfigError);
    await expect(svc.listDocs(WS, REPO)).rejects.toThrow(/docs\/\[ab\]\.md/);
  });
});

describe('listDocs', () => {
  it('lists the 3 docs with tokenizer counts; big doc is estimated', async () => {
    await put('specs/a.md', 'spec text');
    await put('a/b/docs/b.md', 'doc text here');
    await put('insights/c.md', 'insight');
    await put('src/readme.md', 'not a doc');
    await put('node_modules/p/docs/q.md', 'no');
    await put('docs/big.md', Buffer.alloc(600 * 1024, 'a'));
    await put('docs/notes.txt', 'no');
    const { svc, tokenizer } = build({ clone: dir, attachments: [att('agent', 'agent-1', 'specs/a.md')] });
    const res = await svc.listDocs(WS, REPO);
    expect(res.status).toBe('ok');
    expect(res.docs.map((d) => d.path)).toEqual(['a/b/docs/b.md', 'docs/big.md', 'insights/c.md', 'specs/a.md']);
    const a = res.docs.find((d) => d.path === 'specs/a.md')!;
    expect(a).toMatchObject({
      type: 'spec',
      tokens: tokenizer.count('spec text'),
      tokens_estimated: false,
      used_by_agents: 1,
    });
    const big = res.docs.find((d) => d.path === 'docs/big.md')!;
    expect(big).toMatchObject({ tokens: Math.ceil((600 * 1024) / 4), tokens_estimated: true });
  });
  it('not_cloned when there is no clone', async () => {
    for (const clone of [null, join(dir, 'missing')]) {
      const res = await build({ clone }).svc.listDocs(WS, REPO);
      expect(res).toMatchObject({ status: 'not_cloned', truncated: false, docs: [] });
    }
  });
  it('custom roots switch the list and type is other', async () => {
    await put('adr/1.md', 'x');
    await put('docs/d.md', 'x');
    const res = await build({ clone: dir, roots: ['adr/**/*.md'] }).svc.listDocs(WS, REPO);
    expect(res.docs.map((d) => [d.path, d.type])).toEqual([['adr/1.md', 'other']]);
  });
  it.skipIf(!!process.env.CI)('500 files / ~5 MB list in under 2 s', async () => {
    const body = 'lorem ipsum '.repeat(850);
    for (let i = 0; i < 500; i++) await put(`docs/d${i}.md`, body);
    const t0 = Date.now();
    const res = await build({ clone: dir }).svc.listDocs(WS, REPO);
    expect(res.docs).toHaveLength(500);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('getDocContent', () => {
  it('unlisted paths return undefined and read nothing', async () => {
    const dotEnv = '.' + 'env';
    await put('src/readme.md', 'x');
    await put(dotEnv, 'VALUE=1');
    const { svc, tokenizer } = build({ clone: dir });
    const spy = vi.spyOn(cloneDocs, 'readCloneDoc');
    for (const p of ['../../' + dotEnv, dotEnv, 'src/readme.md']) {
      expect(await svc.getDocContent(WS, REPO, p)).toBeUndefined();
    }
    expect(spy).not.toHaveBeenCalled();
    expect(tokenizer.count).not.toHaveBeenCalled();
  });
  it('returns text for a listed doc; a 3 MB doc is truncated', async () => {
    await put('docs/a.md', 'hello');
    await put('docs/huge.md', Buffer.alloc(3 * 1024 * 1024, 'a'));
    const { svc } = build({ clone: dir });
    expect(await svc.getDocContent(WS, REPO, 'docs/a.md')).toMatchObject({
      text: 'hello',
      type: 'doc',
      truncated: false,
    });
    const huge = await svc.getDocContent(WS, REPO, 'docs/huge.md');
    expect(huge?.truncated).toBe(true);
    expect(huge!.text.length).toBe(2 * 1024 * 1024);
  });
});

describe('attachments', () => {
  it('setAttachments rejects an unlisted new path and never calls agents update', async () => {
    await put('docs/a.md', 'a');
    const { svc, agentsRepo, atts } = build({ clone: dir });
    await expect(
      svc.setAttachments(WS, 'agent', 'agent-1', { repo_id: REPO, paths: ['docs/a.md', 'src/x.md'], detach: [] }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(atts).toHaveLength(0);
    const view = await svc.setAttachments(WS, 'agent', 'agent-1', { repo_id: REPO, paths: ['docs/a.md'], detach: [] });
    expect(view.paths).toEqual(['docs/a.md']);
    expect(agentsRepo.update).not.toHaveBeenCalled();
  });
  it('rejects attaching a doc over 512 KB', async () => {
    await put('docs/big.md', Buffer.alloc(600 * 1024, 'a'));
    const { svc } = build({ clone: dir });
    await expect(
      svc.setAttachments(WS, 'agent', 'agent-1', { repo_id: REPO, paths: ['docs/big.md'], detach: [] }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      svc.setDocAttachment(WS, REPO, { path: 'docs/big.md', owner_kind: 'agent', owner_id: 'agent-1', attached: true }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
  it('keeps a not-listed attached path unless detached; reports not_in_repo', async () => {
    await put('docs/a.md', 'a');
    const { svc, atts } = build({ clone: dir, attachments: [att('agent', 'agent-1', 'other/docs/gone.md')] });
    let view = await svc.setAttachments(WS, 'agent', 'agent-1', { repo_id: REPO, paths: ['docs/a.md'], detach: [] });
    expect([...view.paths].sort()).toEqual(['docs/a.md', 'other/docs/gone.md']);
    expect(view.not_in_repo).toEqual(['other/docs/gone.md']);
    view = await svc.setAttachments(WS, 'agent', 'agent-1', {
      repo_id: REPO,
      paths: ['docs/a.md'],
      detach: ['other/docs/gone.md'],
    });
    expect(view).toMatchObject({ paths: ['docs/a.md'], not_in_repo: [] });
    expect(atts).toHaveLength(1);
  });
  it('page toggle attaches/detaches and reports attached-to', async () => {
    await put('docs/a.md', 'a');
    const { svc } = build({ clone: dir });
    const on = await svc.setDocAttachment(WS, REPO, {
      path: 'docs/a.md',
      owner_kind: 'skill',
      owner_id: 'skill-1',
      attached: true,
    });
    expect(on.skills).toEqual([{ id: 'skill-1', name: 'Skill One' }]);
    const off = await svc.setDocAttachment(WS, REPO, {
      path: 'docs/a.md',
      owner_kind: 'skill',
      owner_id: 'skill-1',
      attached: false,
    });
    expect(off.skills).toEqual([]);
    expect((await svc.getAttachedTo(WS, REPO, 'docs/a.md')).agents).toEqual([]);
  });
});

describe('cross-workspace', () => {
  it('foreign owner/repo/agent -> NotFoundError', async () => {
    await put('docs/a.md', 'a');
    const { svc } = build({ clone: dir });
    await expect(svc.listDocs(OTHER_WS, REPO)).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.getDocContent(OTHER_WS, REPO, 'docs/a.md')).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.getAttachments(WS, 'agent', 'agent-x', REPO)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      svc.setAttachments(WS, 'agent', 'agent-x', { repo_id: REPO, paths: [], detach: [] }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      svc.setDocAttachment(WS, REPO, { path: 'docs/a.md', owner_kind: 'agent', owner_id: 'agent-x', attached: true }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.getAttachedTo(OTHER_WS, REPO, 'docs/a.md')).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.resolveForAgentRepo(WS, 'agent-x', REPO)).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.resolveForAgentRepo(OTHER_WS, 'agent-1', REPO)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('resolveForAgent', () => {
  const skills = [
    { id: 'skill-1', name: 'Skill One', enabled: true, workspaceId: WS },
    { id: 'skill-2', name: 'Skill Two', enabled: true, workspaceId: WS },
    { id: 'skill-off', name: 'Off', enabled: false, workspaceId: WS },
    { id: 'skill-foreign', name: 'Foreign', enabled: true, workspaceId: OTHER_WS },
  ];

  it('orders agent -> skill1 -> skill2, dedupes, ignores disabled/foreign skills, never touches git', async () => {
    await put('docs/a.md', 'AAA');
    await put('docs/b.md', 'BBB');
    await put('specs/c.md', 'CCC');
    await put('specs/d.md', 'DDD');
    const { svc } = build({
      clone: dir,
      skills,
      attachments: [
        att('agent', 'agent-1', 'docs/b.md'),
        att('skill', 'skill-1', 'docs/b.md'),
        att('skill', 'skill-1', 'docs/a.md'),
        att('skill', 'skill-2', 'specs/c.md'),
        att('skill', 'skill-off', 'specs/d.md'),
        att('skill', 'skill-foreign', 'specs/d.md'),
      ],
    });
    const res = await svc.resolveForAgent(WS, 'agent-1', { id: REPO, clonePath: dir });
    expect(res.map((r) => [r.path, r.origin.kind, r.origin.name, r.status])).toEqual([
      ['docs/b.md', 'agent', 'Agent One', 'attached'],
      ['docs/a.md', 'skill', 'Skill One', 'attached'],
      ['specs/c.md', 'skill', 'Skill Two', 'attached'],
    ]);
    expect(res[0]).toMatchObject({ text: 'BBB', reason: null, type: 'doc', tokens: 1 });
    expect((await svc.resolveForAgentRepo(WS, 'agent-1', REPO)).map((r) => r.path)).toEqual(res.map((r) => r.path));
  });

  it('skip reasons: not_found, not_allowed, too_large, outside_repo, clone_missing', async () => {
    await put('docs/ok.md', 'ok');
    await put('docs/big.md', Buffer.alloc(600 * 1024, 'a'));
    const outside = await mkdtemp(join(tmpdir(), 'pc-out-'));
    await writeFile(join(outside, 'secret.md'), 'secret');
    if (process.platform !== 'win32') await symlink(join(outside, 'secret.md'), join(dir, 'docs/link.md'));
    const paths = ['docs/ok.md', 'docs/missing.md', 'docs/big.md', 'src/x.md', '../x.md', 'docs/link.md'];
    const { svc } = build({ clone: dir, attachments: paths.map((p) => att('agent', 'agent-1', p)) });
    const res = await svc.resolveForAgent(WS, 'agent-1', { id: REPO, clonePath: dir });
    const by = Object.fromEntries(res.map((r) => [r.path, r.reason]));
    expect(by).toMatchObject({
      'docs/ok.md': null,
      'docs/missing.md': 'not_found',
      'docs/big.md': 'too_large',
      'src/x.md': 'not_allowed',
      '../x.md': 'not_allowed',
    });
    if (process.platform !== 'win32') expect(by['docs/link.md']).toBe('outside_repo');
    expect(res.find((r) => r.path === 'docs/big.md')).toMatchObject({ status: 'skipped', tokens: 0, text: null });
    await rm(outside, { recursive: true, force: true });

    const gone = await svc.resolveForAgent(WS, 'agent-1', { id: REPO, clonePath: null });
    expect(gone.every((r) => r.reason === 'clone_missing' && r.status === 'skipped')).toBe(true);
    const missingDir = await svc.resolveForAgent(WS, 'agent-1', { id: REPO, clonePath: join(dir, 'nope') });
    expect(missingDir.every((r) => r.reason === 'clone_missing')).toBe(true);
  });

  it('over_budget: first doc that would pass 16000 and all later readable docs are skipped', async () => {
    // FakeTokenizer: ceil(len/3). 30000 chars = 10000 tokens.
    await put('docs/a.md', 'a'.repeat(30000));
    await put('docs/b.md', 'b'.repeat(30000));
    await put('docs/c.md', 'c'); // would fit, but follows the stop
    const { svc } = build({
      clone: dir,
      attachments: ['docs/a.md', 'docs/b.md', 'docs/c.md', 'docs/missing.md'].map((p) => att('agent', 'agent-1', p)),
    });
    const res = await svc.resolveForAgent(WS, 'agent-1', { id: REPO, clonePath: dir });
    expect(res.map((r) => [r.path, r.reason])).toEqual([
      ['docs/a.md', null],
      ['docs/b.md', 'over_budget'],
      ['docs/c.md', 'over_budget'],
      ['docs/missing.md', 'not_found'],
    ]);
  });

  it('returns [] when nothing is attached', async () => {
    const { svc } = build({ clone: dir });
    expect(await svc.resolveForAgent(WS, 'agent-1', { id: REPO, clonePath: dir })).toEqual([]);
  });
});
