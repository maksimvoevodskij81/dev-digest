import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { WorkProfileRepository } from '../src/modules/work-profile/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[work-profile-repository] Docker not available - skipping integration tests.');
}

d('WorkProfileRepository.forkInfo (AC-2c)', () => {
  let pg: PgFixture;
  let repo: WorkProfileRepository;
  let wsA: string;
  let wsB: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    repo = new WorkProfileRepository(db);
    [{ id: wsA }] = (await db.insert(t.workspaces).values({ name: 'wp-a' }).returning()) as { id: string }[];
    [{ id: wsB }] = (await db.insert(t.workspaces).values({ name: 'wp-b' }).returning()) as { id: string }[];
    await db.insert(t.repos).values({
      workspaceId: wsA, owner: 'colleague', name: 'api', fullName: 'colleague/api',
      forkCheck: 'fork', forkParentOwner: 'friend', forkSourceOwner: 'WorkCo',
    });
  }, 120_000);

  afterAll(async () => {
    await pg?.stop();
  });

  it('finds a repo whatever the casing of the name in the PR body', async () => {
    const rows = await repo.forkInfo(wsA, ['Colleague/API']);
    // expected: the stored row is found although the reference uses other casing
    expect(rows.map((r) => r.fullName)).toEqual(['colleague/api']);
    // expected: its fork root comes back for the routing check
    expect(rows[0]!.forkSourceOwner).toBe('WorkCo');
  });

  it('does not read another workspace', async () => {
    // expected: the same name in another workspace gives nothing
    expect(await repo.forkInfo(wsB, ['colleague/api'])).toEqual([]);
  });
});
