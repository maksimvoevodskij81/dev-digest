import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AgentPerfQuery } from '@devdigest/shared/contracts/productionize.js';
import { getContext } from '../_shared/context.js';
import { AgentPerformanceService } from './service.js';

/** GET /agents/performance - a static segment, it wins over /agents/:id. */
export default async function agentPerformanceRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new AgentPerformanceService(app.container);

  app.get('/agents/performance', { schema: { querystring: AgentPerfQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.get(workspaceId, req.query);
  });
}
