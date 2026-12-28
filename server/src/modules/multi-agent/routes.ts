import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { EstimateQuery } from '@devdigest/shared/contracts/multi-agent.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { ValidationError } from '../../platform/errors.js';
import { MultiAgentService } from './service.js';

/**
 * Multi-agent review reads (thin delivery layer).
 *   GET /multi-runs/estimate?agent_ids=a,b · /multi-runs/:id · /multi-runs/:id/findings
 *   GET /pulls/:id/multi-runs/latest · /pulls/:id/finding-groups
 */
export default async function multiAgentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new MultiAgentService(app.container);

  app.get('/multi-runs/estimate', { schema: { querystring: EstimateQuery } }, async (req) => {
    const ids = req.query.agent_ids.split(',').filter(Boolean);
    if (!ids.every((id) => z.string().uuid().safeParse(id).success)) throw new ValidationError('Invalid agent id');
    const { workspaceId } = await getContext(app.container, req);
    return service.estimate(workspaceId, ids);
  });
  app.get('/multi-runs/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.get(workspaceId, req.params.id);
  });
  app.get('/multi-runs/:id/findings', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.findings(workspaceId, req.params.id);
  });
  app.get('/pulls/:id/multi-runs/latest', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.latest(workspaceId, req.params.id);
  });
  app.get('/pulls/:id/finding-groups', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.pullGroups(workspaceId, req.params.id);
  });
}
