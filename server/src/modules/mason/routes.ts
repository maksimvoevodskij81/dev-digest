import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  MASON_KEY_RE,
  MasonBoard,
  MasonInbox,
  MasonTicket,
} from '@devdigest/shared/contracts/mason.js';
import { getContext } from '../_shared/context.js';
import { MasonService } from './service.js';

const KeyParams = z.object({ key: z.string().regex(MASON_KEY_RE) });
const RATE_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };

/**
 * Mason cockpit, read only. Thin delivery layer (GET only).
 *   GET /mason/board        -> MasonBoard
 *   GET /mason/tickets/:key -> MasonTicket
 *   GET /mason/inbox        -> MasonInbox
 */
export default async function masonRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  // One service per plugin (not per request): it owns the 10 s cache.
  const service = new MasonService(app.container);

  app.get('/mason/board', { schema: { response: { 200: MasonBoard } }, config: RATE_LIMIT }, async (req) => {
    await getContext(app.container, req);
    return service.getBoard();
  });

  app.get(
    '/mason/tickets/:key',
    { schema: { params: KeyParams, response: { 200: MasonTicket } }, config: RATE_LIMIT },
    async (req) => {
      await getContext(app.container, req);
      return service.getTicket(req.params.key);
    },
  );

  app.get('/mason/inbox', { schema: { response: { 200: MasonInbox } }, config: RATE_LIMIT }, async (req) => {
    await getContext(app.container, req);
    return service.getInbox();
  });
}
