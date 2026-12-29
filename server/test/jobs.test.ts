import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../src/db/client.js';
import { JobRunner } from '../src/platform/jobs.js';

/** The two queries JobRunner makes, with every `update().set()` recorded. */
function fakeDb() {
  const updates: Record<string, unknown>[] = [];
  const db = {
    insert: () => ({ values: () => ({ returning: async () => [{ id: 'job-1' }] }) }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        updates.push(values);
        return { where: async () => undefined };
      },
    }),
  } as unknown as Db;
  return { db, updates };
}

describe('JobRunner', () => {
  const unhandled = vi.fn();

  afterEach(() => {
    process.off('unhandledRejection', unhandled);
    unhandled.mockReset();
  });

  it('a failed job nobody waits for is saved as failed and does not stop the process', async () => {
    process.on('unhandledRejection', unhandled);
    const { db, updates } = fakeDb();
    const jobs = new JobRunner(db, { retries: 0 });
    jobs.register('clone', async () => {
      throw new Error('clone failed');
    });

    await jobs.enqueue('ws-1', 'clone', {});
    await jobs.onIdle();
    // Node reports unhandled rejections once the microtasks are done
    await new Promise((resolve) => setImmediate(resolve));

    // the reason of the failure is kept in the jobs row
    expect(updates.at(-1)).toMatchObject({ status: 'failed', error: 'clone failed' });
    // Node exits on an unhandled rejection, so there must be none
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('a caller that waits for the job still gets the error', async () => {
    const jobs = new JobRunner(fakeDb().db, { retries: 0 });
    jobs.register('clone', async () => {
      throw new Error('clone failed');
    });

    const { done } = await jobs.enqueue('ws-1', 'clone', {});

    // awaiting `done` reports the failure
    await expect(done).rejects.toThrow('clone failed');
  });

  it('jobs lost by a restart are marked failed with the reason', async () => {
    const set = vi.fn(() => ({ where: () => ({ returning: async () => [{ id: 'job-1' }] }) }));

    const out = await new JobRunner({ update: () => ({ set }) } as unknown as Db).failInterrupted();

    // the row says why it stopped
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', error: 'interrupted (server restart)' }));
    // the boot log can say how many
    expect(out).toBe(1);
  });
});
