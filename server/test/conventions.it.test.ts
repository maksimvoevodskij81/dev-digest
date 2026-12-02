import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';
import type { Convention, ConventionList, ConventionSkillDraft } from '@devdigest/shared/contracts/conventions.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[conventions] Docker not available — skipping integration tests.');
}

const A_TS = [
  "import { NotFoundError } from './errors.js';",
  '',
  'export async function loadUser(id: string) {',
  '  if (!id) throw new NotFoundError("user");',
  '  return { id };',
  '}',
].join('\n');

const cand = (rule: string, snippet: string, category = 'errors', confidence = 0.8, path = 'src/a.ts') => ({
  category,
  rule,
  evidence_path: path,
  evidence_snippet: snippet,
  confidence,
});

/** Conventions Extractor against a real Postgres (spec §7). */
d('conventions (Postgres)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let workspaceId: string;
  let repoId: string;
  let clone: string;
  const fixtures: Record<string, unknown> = {};
  const llm = new MockLLMProvider('openai', { structuredBySchema: fixtures });

  beforeAll(async () => {
    clone = await mkdtemp(join(tmpdir(), 'conv-it-'));
    await mkdir(join(clone, 'src'), { recursive: true });
    await writeFile(join(clone, 'tsconfig.json'), '{ "compilerOptions": { "strict": true } }');
    await writeFile(join(clone, 'src', 'a.ts'), A_TS);

    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'app', fullName: 'acme/app', clonePath: clone })
      .returning();
    repoId = repo!.id;

    const repoIntel = { getConventionSamples: async () => ['src/a.ts'] } as unknown as RepoIntel;
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient(), llm: { openai: llm }, repoIntel },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (clone) await rm(clone, { recursive: true, force: true });
  });

  const extract = () => app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
  const list = async () =>
    (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` })).json() as ConventionList;
  const patch = (id: string, payload: object) =>
    app.inject({ method: 'PATCH', url: `/conventions/${id}`, payload });
  const byRule = (l: ConventionList, rule: string) => l.items.find((c) => c.rule === rule) as Convention;

  it('never scanned → scan null, empty list; skill-draft 422', async () => {
    expect(await list()).toEqual({ scan: null, items: [] });
    const r = await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions/skill-draft` });
    expect(r.statusCode).toBe(422);
  });

  it('extract: one model call, verified candidates persisted (survive reload)', async () => {
    fixtures.ConventionExtraction = {
      candidates: [
        cand('Throw NotFoundError for missing ids', 'if (!id) throw new NotFoundError("user");', 'errors', 0.9),
        cand('Use .js extensions in relative imports', "import { NotFoundError } from './errors.js';", 'imports', 0.7),
        cand('Name async loaders loadX', 'export async function loadUser(id: string) {', 'naming', 0.6),
        cand('Invented', 'function nope() {}'),
        cand('Wrong path', 'return { id };', 'errors', 0.5, 'src/other.ts'),
      ],
    };
    const before = llm.calls.length;
    const res = await extract();
    expect(res.statusCode).toBe(200);
    expect(llm.calls.length - before).toBe(1);
    const body = res.json() as ConventionList;
    expect(body.scan).toMatchObject({ sample_count: 2, kept_count: 3, dropped_count: 2, model: 'openai/gpt-5.4' });
    expect(body.items.map((c) => c.rule)).toEqual([
      'Throw NotFoundError for missing ids',
      'Use .js extensions in relative imports',
      'Name async loaders loadX',
    ]);
    expect(byRule(body, 'Throw NotFoundError for missing ids')).toMatchObject({
      status: 'pending',
      evidence_path: 'src/a.ts',
      evidence_line_start: 4,
      evidence_line_end: 4,
      category: 'errors',
    });
    expect(await list()).toEqual(body);
  });

  it('accept / reject / edit persist; accepted column kept in sync', async () => {
    const l = await list();
    const a = byRule(l, 'Throw NotFoundError for missing ids');
    const r = byRule(l, 'Use .js extensions in relative imports');
    const acc = await patch(a.id, { status: 'accepted', rule: 'Throw NotFoundError when an id is missing' });
    expect(acc.statusCode).toBe(200);
    expect(acc.json()).toMatchObject({ status: 'accepted', accepted: true, rule: 'Throw NotFoundError when an id is missing' });
    expect((await patch(r.id, { status: 'rejected' })).json()).toMatchObject({ status: 'rejected', accepted: false });
    expect((await patch(r.id, {})).statusCode).toBe(422);

    const [row] = await pg.handle.db.select().from(t.conventions).where(eq(t.conventions.id, a.id));
    expect(row!.accepted).toBe(true);
    const after = await list();
    expect(after.items.at(-1)!.id).toBe(r.id); // rejected last
    expect(byRule(after, 'Use .js extensions in relative imports').status).toBe('rejected');
  });

  it('re-scan keeps accepted/rejected, replaces pending, adds no duplicates', async () => {
    fixtures.ConventionExtraction = {
      candidates: [
        cand('throw notfounderror when an id is missing.', 'if (!id) throw new NotFoundError("user");'),
        cand('Use .JS extensions in relative imports', "import { NotFoundError } from './errors.js';", 'imports'),
        cand('Return plain objects from loaders', 'return { id };', 'style', 0.4),
      ],
    };
    expect((await extract()).statusCode).toBe(200);
    const l = await list();
    expect(l.items.map((c) => [c.rule, c.status])).toEqual([
      ['Throw NotFoundError when an id is missing', 'accepted'],
      ['Return plain objects from loaders', 'pending'],
      ['Use .js extensions in relative imports', 'rejected'],
    ]);
    expect(l.scan).toMatchObject({ kept_count: 3, dropped_count: 0 });
  });

  it('skill-draft: accepted only, single and per-category', async () => {
    const l = await list();
    await patch(byRule(l, 'Return plain objects from loaders').id, { status: 'accepted' });
    const single = (
      await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions/skill-draft?mode=single` })
    ).json() as ConventionSkillDraft[];
    expect(single).toHaveLength(1);
    expect(single[0]!.name).toBe('repo-conventions');
    expect(single[0]!.description).toBe('2 house conventions extracted from acme/app');
    expect(single[0]!.body).toContain('Throw NotFoundError when an id is missing');
    expect(single[0]!.body).toContain('Evidence `src/a.ts:4-4`');
    expect(single[0]!.body).not.toContain('relative imports');

    const per = (
      await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions/skill-draft?mode=per-category` })
    ).json() as ConventionSkillDraft[];
    expect(per.map((p) => p.name)).toEqual(['repo-conventions-errors', 'repo-conventions-style']);
  });

  it('create skills → convention/extracted v1; second create → same skill v2', async () => {
    const [draft] = (
      await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions/skill-draft` })
    ).json() as ConventionSkillDraft[];
    const first = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skills`,
      payload: { skills: [{ name: draft!.name, description: draft!.description, body: draft!.body }] },
    });
    expect(first.statusCode).toBe(201);
    const [s1] = first.json();
    expect(s1).toMatchObject({ name: 'repo-conventions', type: 'convention', source: 'extracted', version: 1, enabled: true });
    expect(s1.body).toContain('Throw NotFoundError when an id is missing');
    expect(s1.body).not.toContain('relative imports');

    const second = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skills`,
      payload: { skills: [{ name: 'repo-conventions', description: 'edited', body: `${draft!.body}\nExtra.` }] },
    });
    expect(second.statusCode).toBe(201);
    const [s2] = second.json();
    expect(s2).toMatchObject({ id: s1.id, version: 2, description: 'edited' });

    const skills = await pg.handle.db
      .select()
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.name, 'repo-conventions')));
    expect(skills).toHaveLength(1);
    const versions = await pg.handle.db.select().from(t.skillVersions).where(eq(t.skillVersions.skillId, s1.id));
    expect(versions.map((v) => v.version).sort()).toEqual([1, 2]);

    const dup = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skills`,
      payload: { skills: [{ name: 'x-a', body: 'a' }, { name: 'x-a', body: 'b' }] },
    });
    expect(dup.statusCode).toBe(422);
  });

  it('never overwrites a non-convention skill that shares the name (pr-self-review)', async () => {
    const manual = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: 'repo-conventions-style', type: 'custom', body: '# mine', description: 'Use when testing' },
    });
    expect(manual.statusCode).toBe(201);
    const r = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skills`,
      payload: { skills: [{ name: 'repo-conventions-style', description: 'x', body: '# extracted' }] },
    });
    expect(r.statusCode).toBe(422);
    const after = (await app.inject({ method: 'GET', url: `/skills/${manual.json().id}` })).json();
    expect(after).toMatchObject({ body: '# mine', type: 'custom', version: 1 });
  });

  it('no clone → 422 with a clear message', async () => {
    const [bare] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'bare', fullName: 'acme/bare' })
      .returning();
    const r = await app.inject({ method: 'POST', url: `/repos/${bare!.id}/conventions/extract` });
    expect(r.statusCode).toBe(422);
    expect(r.json().error.message).toBe('Repository is not cloned yet');
  });

  it('cross-workspace: foreign repo and convention are 404', async () => {
    const db = pg.handle.db;
    const [otherWs] = await db.insert(t.workspaces).values({ name: 'other-conv' }).returning();
    const [foreignRepo] = await db
      .insert(t.repos)
      .values({ workspaceId: otherWs!.id, owner: 'x', name: 'y', fullName: 'x/y', clonePath: clone })
      .returning();
    const [foreignConv] = await db
      .insert(t.conventions)
      .values({ workspaceId: otherWs!.id, repoId: foreignRepo!.id, rule: 'Foreign rule' })
      .returning();
    const base = `/repos/${foreignRepo!.id}/conventions`;
    expect((await app.inject({ method: 'GET', url: base })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `${base}/extract` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `${base}/skill-draft` })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: 'POST', url: `${base}/skills`, payload: { skills: [{ name: 'z', body: 'b' }] } }))
        .statusCode,
    ).toBe(404);
    expect((await patch(foreignConv!.id, { status: 'accepted' })).statusCode).toBe(404);
    const [still] = await db.select().from(t.conventions).where(eq(t.conventions.id, foreignConv!.id));
    expect(still!.status).toBe('pending');
  });
});
