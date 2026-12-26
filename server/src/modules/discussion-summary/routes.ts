import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { DiscussionSummaryResponse } from '@devdigest/shared/contracts/pr-discussion.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { DiscussionSummaryService } from './service.js';

/**
 * Model summary of a PR discussion. Thin delivery layer.
 *   GET  /pulls/:id/discussion/summary -> last summary or null (never calls the model)
 *   POST /pulls/:id/discussion/summary -> new summary, one model call; rate limited
 */
export default async function discussionSummaryRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new DiscussionSummaryService(app.container);

  app.get(
    '/pulls/:id/discussion/summary',
    { schema: { params: IdParams, response: { 200: DiscussionSummaryResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return { summary: await service.get(workspaceId, req.params.id) };
    },
  );

  app.post(
    '/pulls/:id/discussion/summary',
    {
      schema: { params: IdParams, response: { 200: DiscussionSummaryResponse } },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return { summary: await service.generate(workspaceId, req.params.id) };
    },
  );
}
