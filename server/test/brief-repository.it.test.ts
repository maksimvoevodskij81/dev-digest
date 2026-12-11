import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { BriefRepository } from '../src/modules/brief/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[brief-repository] Docker not available - skipping integration tests.');
}

d('BriefRepository (pr_brief)', () => {
  let pg: PgFixture;
  let repo: BriefRepository;
  let wsA: string;
  let wsB: string;
  let prA: string;
  let prB: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    repo = new BriefRepository(db);
    [{ id: wsA }] = (await db.insert(t.workspaces).values({ name: 'brief-a' }).returning()) as { id: string }[];
    [{ id: wsB }] = (await db.insert(t.workspaces).values({ name: 'brief-b' }).returning()) as { id: string }[];
    const [r] = await db
      .insert(t.repos)
      .values({ workspaceId: wsA, owner: 'o', name: 'n', fullName: 'o/n' })
      .returning();
    const mkPr = async (number: number) =>
      (
        await db
          .insert(t.pullRequests)
          .values({
            workspaceId: wsA,
            repoId: r!.id,
            number,
            title: `pr ${number}`,
            author: 'a',
            branch: 'b',
            base: 'main',
            headSha: `sha${number}`,
          })
          .returning()
      )[0]!.id;
    prA = await mkPr(1);
    prB = await mkPr(2);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const count = async (prId: string) =>
    (await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId))).length;

  it('returns undefined when nothing is cached', async () => {
    expect(await repo.getCached(wsA, prA)).toBeUndefined();
  });

  it('upsert then read returns the json', async () => {
    await repo.upsert(prA, { brief: 'A1' });
    expect(await repo.getCached(wsA, prA)).toEqual({ brief: 'A1' });
  });

  it('a second upsert replaces the first (one row)', async () => {
    await repo.upsert(prA, { brief: 'A2' });
    expect(await repo.getCached(wsA, prA)).toEqual({ brief: 'A2' });
    expect(await count(prA)).toBe(1);
  });

  it('two cached PRs in one workspace: each read returns its own json', async () => {
    await repo.upsert(prB, { brief: 'B1' });
    expect(await repo.getCached(wsA, prA)).toEqual({ brief: 'A2' });
    expect(await repo.getCached(wsA, prB)).toEqual({ brief: 'B1' });
  });

  it('another workspace gets undefined', async () => {
    expect(await repo.getCached(wsB, prA)).toBeUndefined();
  });

  it('deleting the PR cascades to pr_brief', async () => {
    await pg.handle.db.delete(t.pullRequests).where(eq(t.pullRequests.id, prB));
    expect(await count(prB)).toBe(0);
    expect(await repo.getCached(wsA, prB)).toBeUndefined();
  });
});
