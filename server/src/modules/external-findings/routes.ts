import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { ExternalImportResult, ExternalImportStatus } from '@devdigest/shared/contracts/external-findings.js';
import { PrDiscussion } from '@devdigest/shared/contracts/pr-discussion.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { ExternalFindingsService } from './service.js';

/**
 * External review comments (read only). Thin delivery layer.
 *   POST /pulls/:id/comments/import        -> ExternalImportResult (no body; rate limited)
 *   GET  /pulls/:id/comments/import-status -> ExternalImportStatus
 *   GET  /pulls/:id/discussion             -> PrDiscussion (live read, nothing stored; rate limited)
 */
export default async function externalFindingsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new ExternalFindingsService(app.container);

  app.post(
    '/pulls/:id/comments/import',
    {
      schema: { params: IdParams, response: { 200: ExternalImportResult } },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.importForPr(workspaceId, req.params.id);
    },
  );

  app.get(
    '/pulls/:id/comments/import-status',
    { schema: { params: IdParams, response: { 200: ExternalImportStatus } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getStatus(workspaceId, req.params.id);
    },
  );

  app.get(
    '/pulls/:id/discussion',
    {
      schema: { params: IdParams, response: { 200: PrDiscussion } },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getDiscussion(workspaceId, req.params.id);
    },
  );
}
