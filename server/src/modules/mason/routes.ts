import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  MASON_CHILD_ID_RE,
  MASON_KEY_RE,
  MASON_SHOT_FILE_RE,
  MasonBoard,
  MasonDecision,
  MasonDecisionResult,
  MasonEpicBoard,
  MasonInbox,
  MasonPeek,
  MasonPrDecisionBody,
  MasonRuns,
  MasonTestBody,
  MasonTicket,
  MasonTicketAction,
  MasonTranslateBody,
  MasonTranslation,
} from '@devdigest/shared/contracts/mason.js';
import { getContext } from '../_shared/context.js';
import { MasonActions } from './actions.js';
import { MasonService } from './service.js';

const KeyParams = z.object({ key: z.string().regex(MASON_KEY_RE) });
const ShotParams = KeyParams.extend({ child: z.string().regex(MASON_CHILD_ID_RE), file: z.string().regex(MASON_SHOT_FILE_RE) });
const RATE_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };

/**
 * Mason cockpit. Thin delivery layer. Every POST but `cancel` and `translate` needs the setting `mason_writes_enabled`.
 *   GET /mason/board        -> MasonBoard
 *   GET /mason/tickets/:key -> MasonTicket
 *   GET /mason/tickets/:key/test-shots/:child/:file -> one PNG of the last test
 *   GET /mason/epics/:key   -> MasonEpicBoard (one `board` call, read-only)
 *   GET /mason/inbox        -> MasonInbox
 *   GET /mason/runs         -> MasonRuns
 *   POST /mason/tickets/:key/decide -> approve or reject one item, then start `run` (paid)
 *   POST /mason/tickets/:key/pr-decision -> merge, finish or recheck a green PR; merge and finish then start `run` (paid)
 *   GET /mason/tickets/:key/peek -> MasonPeek (the Jira ticket, before it is started)
 *   POST /mason/tickets/:key/action -> start, archive, restore, continue or restart a ticket; start, continue and restart then `run` (paid)
 *   POST /mason/tickets/:key/test -> start `test` of one child (paid): requests to the test environment
 *   POST /mason/tickets/:key/cancel -> stop that run or test
 *   POST /mason/translate -> MasonTranslation: a text explained in Russian; needs the setting `translate_enabled` (paid once per text)
 */
export default async function masonRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  // One service per plugin (not per request): it owns the 10 s cache.
  const service = new MasonService(app.container);
  const actions = new MasonActions(app.container, service);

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

  app.get(
    '/mason/tickets/:key/test-shots/:child/:file',
    { schema: { params: ShotParams }, config: RATE_LIMIT },
    async (req, reply) => {
      await getContext(app.container, req);
      const png = await service.testShot(req.params.key, req.params.child, req.params.file);
      return reply
        .header('cache-control', 'no-store')
        // helmet's `same-origin` would block the web page, which runs on another port
        .header('cross-origin-resource-policy', 'same-site')
        .type('image/png')
        .send(png);
    },
  );

  app.get(
    '/mason/epics/:key',
    { schema: { params: KeyParams, response: { 200: MasonEpicBoard } }, config: RATE_LIMIT },
    async (req) => {
      await getContext(app.container, req);
      return service.getEpicBoard(req.params.key);
    },
  );

  app.get('/mason/inbox', { schema: { response: { 200: MasonInbox } }, config: RATE_LIMIT }, async (req) => {
    await getContext(app.container, req);
    return service.getInbox();
  });

  app.get('/mason/runs', { schema: { response: { 200: MasonRuns } }, config: RATE_LIMIT }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return actions.runs(workspaceId);
  });

  app.post(
    '/mason/tickets/:key/decide',
    { schema: { params: KeyParams, body: MasonDecision, response: { 200: MasonDecisionResult } }, config: RATE_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return actions.decide(workspaceId, req.params.key, req.body, app.log);
    },
  );

  app.post(
    '/mason/tickets/:key/pr-decision',
    { schema: { params: KeyParams, body: MasonPrDecisionBody, response: { 200: MasonDecisionResult } }, config: RATE_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return actions.prDecision(workspaceId, req.params.key, req.body, app.log);
    },
  );

  app.get(
    '/mason/tickets/:key/peek',
    { schema: { params: KeyParams, response: { 200: MasonPeek } }, config: RATE_LIMIT },
    async (req) => {
      await getContext(app.container, req);
      return service.peek(req.params.key);
    },
  );

  app.post(
    '/mason/tickets/:key/action',
    { schema: { params: KeyParams, body: MasonTicketAction, response: { 200: MasonDecisionResult } }, config: RATE_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return actions.ticketAction(workspaceId, req.params.key, req.body, app.log);
    },
  );

  app.post(
    '/mason/tickets/:key/test',
    { schema: { params: KeyParams, body: MasonTestBody, response: { 200: MasonDecisionResult } }, config: RATE_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return actions.test(workspaceId, req.params.key, req.body, app.log);
    },
  );

  app.post(
    '/mason/translate',
    { schema: { body: MasonTranslateBody, response: { 200: MasonTranslation } }, config: RATE_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return actions.translate(workspaceId, req.body.text);
    },
  );

  app.post(
    '/mason/tickets/:key/cancel',
    { schema: { params: KeyParams, response: { 200: MasonRuns } }, config: RATE_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return actions.cancel(workspaceId, req.params.key, app.log);
    },
  );
}
