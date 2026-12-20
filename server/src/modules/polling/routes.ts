import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, eq } from 'drizzle-orm';
import * as t from '../../db/schema.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { NotFoundError } from '../../platform/errors.js';
import { RepoService } from '../repos/service.js';
import { ExternalFindingsService } from '../external-findings/service.js';

/**
 * F1 — polling module. MANUAL refresh that ONLY syncs the PR list
 * (new/updated PRs appear, head_sha updates). It does NOT trigger any review —
 * review is manual (user presses Run Review, owned by A2).
 *
 *   POST /repos/:id/poll  → sync PR list from GitHub, bump last_polled_at
 */
export default async function pollingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;

  app.post('/repos/:id/poll', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    const [repo] = await container.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, req.params.id)));
    if (!repo) throw new NotFoundError('Repo not found');

    const gh = await container.github(repo.owner);
    const pulls = await gh.listPullRequests({ owner: repo.owner, name: repo.name });
    await new RepoService(container).syncForkInfoIfNeeded(repo);
    let synced = 0;
    const upserted: { id: string; status: string; updatedAt: Date | null }[] = [];
    for (const pr of pulls) {
      const [row] = await container.db
        .insert(t.pullRequests)
        .values({
          workspaceId,
          repoId: repo.id,
          number: pr.number,
          title: pr.title,
          author: pr.author,
          branch: pr.branch,
          base: pr.base,
          headSha: pr.head_sha,
          additions: pr.additions,
          deletions: pr.deletions,
          filesCount: pr.files_count,
          status: pr.status,
          updatedAt: pr.updated_at ? new Date(pr.updated_at) : null,
        })
        .onConflictDoUpdate({
          target: [t.pullRequests.repoId, t.pullRequests.number],
          set: {
            title: pr.title,
            headSha: pr.head_sha,
            status: pr.status,
            updatedAt: pr.updated_at ? new Date(pr.updated_at) : null,
          },
        })
        .returning({ id: t.pullRequests.id, status: t.pullRequests.status, updatedAt: t.pullRequests.updatedAt });
      if (row) upserted.push(row);
      synced++;
    }
    await container.db
      .update(t.repos)
      .set({ lastPolledAt: new Date() })
      .where(eq(t.repos.id, repo.id));

    // Import external review comments only after the PR list is saved (AC-46b).
    // The service never throws; the try/catch is a second guard.
    let comments_imported = 0;
    let comments_failed = 0;
    try {
      const r = await new ExternalFindingsService(container).importForPoll(
        workspaceId,
        { id: repo.id, owner: repo.owner, name: repo.name },
        upserted,
        req.log,
      );
      comments_imported = r.comments_imported;
      comments_failed = r.comments_failed;
    } catch (err) {
      req.log.warn({ err: err instanceof Error ? err.message : 'unknown' }, 'poll: external import failed');
    }

    // NOTE: no review is triggered here — manual trigger only.
    return { synced, reviewTriggered: false, comments_imported, comments_failed };
  });
}
