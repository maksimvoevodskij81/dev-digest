import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CiExportRequest,
  CiRunsQuery,
} from '@devdigest/shared/contracts/ci-export.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { CiExportService } from './export-service.js';
import { CiIngestService } from './ingest-service.js';

/**
 * Export to CI (delivery only: parse, one service call, return).
 *   POST /agents/:id/ci/preview · /ci/export · GET /agents/:id/ci/installations
 *   GET  /ci/runs · /ci/runs/:id · POST /ci/runs/refresh (body optional)
 */

/**
 * `workflow_text` allows 65,536 chars. Worst case on the wire is 6 bytes per char
 * (control chars JSON-escape to \u00XX), so ~384 KB plus the other fields. 512 KB fits.
 */
const CI_EXPORT_BODY_LIMIT = 512 * 1024;

export default async function ciRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const exporter = new CiExportService(app.container);
  const ingest = new CiIngestService(app.container, app.log);

  app.post(
    '/agents/:id/ci/preview',
    { schema: { params: IdParams, body: CiExportRequest }, bodyLimit: CI_EXPORT_BODY_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return exporter.preview(workspaceId, req.params.id, req.body);
    },
  );

  app.post(
    '/agents/:id/ci/export',
    { schema: { params: IdParams, body: CiExportRequest }, bodyLimit: CI_EXPORT_BODY_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return exporter.export(workspaceId, req.params.id, req.body);
    },
  );

  app.get('/agents/:id/ci/installations', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return exporter.installations(workspaceId, req.params.id);
  });

  app.get('/ci/runs', { schema: { querystring: CiRunsQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return ingest.listRuns(workspaceId, req.query);
  });

  // Static `/ci/runs/refresh` wins over `/ci/runs/:id` (POST vs GET anyway).
  // Body is nullish: Fastify gives null for a POST without a body.
  app.post('/ci/runs/refresh', { schema: { body: z.object({}).nullish() } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return ingest.refresh(workspaceId);
  });

  app.get('/ci/runs/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return ingest.getRun(workspaceId, req.params.id);
  });
}
