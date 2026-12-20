import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import type { FindingLinksResponse } from '@devdigest/shared/contracts/external-findings.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('GET /pulls/:id/finding-links (Postgres)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let workspaceId: string;
  let prId: string;
  let otherPrId: string;
  let withCase: string;
  let withNote: string;
  let plain: string;
  let skillId: string;

  const db = () => pg.handle.db;

  async function pullIn(ws: string, name: string) {
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 1,
        title: 'PR',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'abc',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    return pr!.id;
  }

  async function findingIn(pr: string, title: string) {
    const [rev] = await db()
      .insert(t.reviews)
      .values({ workspaceId, prId: pr, kind: 'review' })
      .returning();
    const [f] = await db()
      .insert(t.findings)
      .values({
        reviewId: rev!.id,
        file: 'a.ts',
        startLine: 1,
        endLine: 1,
        severity: 'WARNING',
        category: 'bug',
        title,
        rationale: 'r',
        confidence: 0.5,
      })
      .returning();
    return f!.id;
  }

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(db()));
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({
      config,
      db: db(),
      overrides: {
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        secrets: new MockSecretsProvider(),
      },
    });

    prId = await pullIn(workspaceId, 'links-main');
    withCase = await findingIn(prId, 'has case');
    withNote = await findingIn(prId, 'has note');
    plain = await findingIn(prId, 'plain');

    const [skill] = await db()
      .insert(t.skills)
      .values({
        workspaceId,
        name: 'links-skill',
        description: 'd',
        type: 'custom',
        source: 'manual',
        body: 'b',
      })
      .returning();
    skillId = skill!.id;
    await db().insert(t.skillVersions).values([
      { skillId, version: 1, body: 'b' },
      { skillId, version: 2, body: 'b2', changeNote: 'n', sourceFindingId: withNote },
    ]);
    await db().insert(t.evalCases).values({
      workspaceId,
      ownerKind: 'skill',
      ownerId: skillId,
      skillId,
      name: 'case-1',
      sourceFindingId: withCase,
    });

    const [ws2] = await db().insert(t.workspaces).values({ name: 'other' }).returning();
    otherPrId = await pullIn(ws2!.id, 'links-other');
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  it('maps eval case and skill note; a finding with neither is absent', async () => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/finding-links` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as FindingLinksResponse;
    expect(body[withCase]!.eval_case).toMatchObject({ owner_kind: 'skill', owner_id: skillId });
    expect(body[withCase]!.skill_note).toBeNull();
    expect(body[withNote]!.skill_note).toEqual({
      skill_id: skillId,
      skill_name: 'links-skill',
      version: 2,
    });
    expect(body[withNote]!.eval_case).toBeNull();
    expect(body[plain]).toBeUndefined();
  });

  it("another workspace's PR -> 404", async () => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${otherPrId}/finding-links` });
    expect(res.statusCode).toBe(404);
  });
});
