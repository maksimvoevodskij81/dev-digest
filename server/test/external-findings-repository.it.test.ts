import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { ExternalFindingsRepository } from '../src/modules/external-findings/repository.js';
import { planImport, toFindingFields } from '../src/modules/external-findings/helpers.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[external-findings-repository] Docker not available - skipping integration tests.');
}

const comment = (id: number, body = 'Use a guard clause here') =>
  toFindingFields({
    id,
    path: 'src/a.ts',
    line: 10,
    original_line: null,
    body,
    html_url: `https://github.com/o/n/pull/1#discussion_r${id}`,
    is_outdated: false,
  });

d('ExternalFindingsRepository', () => {
  let pg: PgFixture;
  let repo: ExternalFindingsRepository;
  let wsA: string;
  let wsB: string;
  let prA: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    repo = new ExternalFindingsRepository(db);
    [{ id: wsA }] = (await db.insert(t.workspaces).values({ name: 'ext-a' }).returning()) as { id: string }[];
    [{ id: wsB }] = (await db.insert(t.workspaces).values({ name: 'ext-b' }).returning()) as { id: string }[];
    const [r] = await db
      .insert(t.repos)
      .values({ workspaceId: wsA, owner: 'o', name: 'n', fullName: 'o/n' })
      .returning();
    [{ id: prA }] = (await db
      .insert(t.pullRequests)
      .values({ workspaceId: wsA, repoId: r!.id, number: 1, title: 'pr', author: 'a', branch: 'b', base: 'main', headSha: 's1' })
      .returning()) as { id: string }[];
  });
  afterAll(async () => {
    await pg?.stop();
  });

  /** One full import pass as the service will do it: lock, read, plan, write. */
  const runImport = (incoming: ReturnType<typeof comment>[], source = 'copilot') =>
    repo.withImportLock(prA, async (tx) => {
      const existing = await repo.findExternalFindings(tx, wsA, prA);
      const plan = planImport(existing, incoming, true);
      if (incoming.length === 0 && existing.length === 0) return plan;
      const reviewId = await repo.upsertReview(tx, wsA, prA, source);
      await repo.applyPlan(tx, reviewId, source, plan, new Map(incoming.map((c) => [c.externalId, 'Copilot'])));
      return plan;
    });

  const findings = () => pg.handle.db.select().from(t.findings);
  const reviews = () => pg.handle.db.select().from(t.reviews).where(eq(t.reviews.prId, prA));

  it('zero eligible comments -> no review row', async () => {
    // expected: nothing to import means no empty review is created (AC-65)
    await runImport([]);
    expect(await reviews()).toHaveLength(0);
  });

  it('importing the same comment twice keeps one finding with the same id', async () => {
    // expected: second pass is a no-op (AC-50, NF-11)
    await runImport([comment(101)]);
    const first = await findings();
    const plan = await runImport([comment(101)]);
    const second = await findings();
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(second[0]!.id).toBe(first[0]!.id);
    expect(plan.counts.imported).toBe(0);
    expect(plan.counts.updated).toBe(0);
    expect(second[0]).toMatchObject({ source: 'copilot', author: 'Copilot', externalId: 101, severity: 'SUGGESTION' });
  });

  it('two parallel imports give one finding and one review', async () => {
    // expected: the advisory lock serialises them (AC-50)
    await Promise.all([runImport([comment(102)]), runImport([comment(102)])]);
    expect((await findings()).filter((f) => f.externalId === 102)).toHaveLength(1);
    expect(await reviews()).toHaveLength(1);
  });

  it('an edit update keeps the accepted decision and sets edited', async () => {
    // expected: decisions are never part of a patch (AC-51, AC-54)
    const [f] = (await findings()).filter((x) => x.externalId === 101);
    const when = new Date('2026-01-01T00:00:00Z');
    await pg.handle.db.update(t.findings).set({ acceptedAt: when }).where(eq(t.findings.id, f!.id));
    await runImport([comment(101, 'A different body'), comment(102)]);
    const [after] = (await findings()).filter((x) => x.externalId === 101);
    expect(after!.id).toBe(f!.id);
    expect(after!.acceptedAt?.toISOString()).toBe(when.toISOString());
    expect(after!.edited).toBe(true);
    expect(after!.rationale).toBe('A different body');
  });

  it('sets and clears the deleted flag', async () => {
    // expected: absent in a full fetch -> flagged; back again -> cleared (AC-52)
    await runImport([comment(102)]);
    expect((await findings()).find((x) => x.externalId === 101)!.deletedOnGithub).toBe(true);
    await runImport([comment(101, 'A different body'), comment(102)]);
    expect((await findings()).find((x) => x.externalId === 101)!.deletedOnGithub).toBe(false);
  });

  it('never returns rows of another workspace', async () => {
    // expected: all reads are scoped by workspace
    expect(await repo.findExternalFindings(pg.handle.db, wsB, prA)).toHaveLength(0);
    expect(await repo.getPullWithRepo(wsB, prA)).toBeUndefined();
    expect(await repo.getPullWithRepo(wsA, prA)).toMatchObject({ pr: { id: prA }, repo: { owner: 'o' } });
    await repo.saveState(wsA, prA, { lastAttemptAt: new Date() });
    expect(await repo.getState(wsB, prA)).toBeUndefined();
    expect(await repo.listStates(wsB, [prA])).toHaveLength(0);
  });

  it('keeps the last success when a later attempt fails', async () => {
    // expected: failure writes last_error only (AC-73)
    const ok = new Date('2026-02-01T00:00:00Z');
    const result = { imported: 1, updated: 0, unchanged: 0, flagged_deleted: 0, skipped_by_author: [], truncated: false };
    await repo.saveState(wsA, prA, { lastAttemptAt: ok, lastSuccessAt: ok, lastError: null, lastResult: result });
    await repo.saveState(wsA, prA, { lastAttemptAt: new Date('2026-02-02T00:00:00Z'), lastError: 'boom' });
    const s = await repo.getState(wsA, prA);
    expect(s!.lastSuccessAt?.toISOString()).toBe(ok.toISOString());
    expect(s!.lastError).toBe('boom');
    expect(s!.lastResult).toEqual(result);
    expect(await repo.listStates(wsA, [prA])).toHaveLength(1);
  });

  it('falls back to default sources when the setting is missing or invalid', async () => {
    // expected: defaults on missing/invalid, stored map when valid
    expect((await repo.getSources(wsA)).map((s) => s.source)).toEqual(['copilot', 'aikido']);
    await pg.handle.db
      .insert(t.settings)
      .values({ workspaceId: wsA, key: 'external_review_sources', value: 'nope' });
    expect((await repo.getSources(wsA)).map((s) => s.source)).toEqual(['copilot', 'aikido']);
    await pg.handle.db
      .update(t.settings)
      .set({ value: [{ login: 'x-bot', source: 'xbot' }] })
      .where(eq(t.settings.workspaceId, wsA));
    expect(await repo.getSources(wsA)).toEqual([{ login: 'x-bot', source: 'xbot' }]);
  });
});
