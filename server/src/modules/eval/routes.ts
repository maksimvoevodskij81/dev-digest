import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalCaseSaveInput,
  EvalRunCreateInput,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { EvalCaseService } from './case-service.js';
import { EvalRunService } from './run-service.js';
import { EvalQueryService } from './query-service.js';
import type { OwnerRef } from './repository.js';

/**
 * Eval pipeline (delivery only: parse, one service call, return).
 *   GET/POST   /agents/:id/eval-cases, /skills/:id/eval-cases
 *   GET/PUT/DELETE /eval-cases/:id · POST /eval-cases/:id/confirm
 *   GET        /findings/:id/eval-draft
 *   POST       /agents/:id/eval-runs, /skills/:id/eval-runs   → 202
 *   GET        /eval-runs/active · /eval-runs/compare?base=&head= · /eval-runs/:id
 *   POST       /eval-runs/:id/promote
 *   GET        /agents/:id/eval-overview, /skills/:id/eval-overview (?days=)
 *   GET        /eval-dashboard
 * Static `/eval-runs/active` and `/eval-runs/compare` are matched before `/eval-runs/:id`
 * by find-my-way (static segments win), and `:id` is a uuid anyway.
 */

const CompareQuery = z.object({ base: z.string().uuid(), head: z.string().uuid() });
const OverviewQuery = z.object({
  days: z.enum(['7', '30', '90', 'all']).default('30'),
});
/** Body is optional: the client may send `{}` or nothing at all (Fastify then gives null). */
const RunBody = EvalRunCreateInput.nullish();

export default async function evalRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const cases = new EvalCaseService(app.container);
  const runs = new EvalRunService(app.container, { logger: app.log });
  const queries = new EvalQueryService(app.container);

  const ownerOf = (kind: OwnerRef['kind'], id: string): OwnerRef => ({ kind, id });

  for (const [path, kind] of [
    ['agents', 'agent'],
    ['skills', 'skill'],
  ] as const) {
    app.get(`/${path}/:id/eval-cases`, { schema: { params: IdParams } }, async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.list(workspaceId, ownerOf(kind, req.params.id));
    });

    app.post(
      `/${path}/:id/eval-cases`,
      { schema: { params: IdParams, body: EvalCaseSaveInput } },
      async (req, reply) => {
        const { workspaceId } = await getContext(app.container, req);
        const created = await cases.create(workspaceId, ownerOf(kind, req.params.id), req.body);
        return reply.status(201).send(created);
      },
    );

    app.post(
      `/${path}/:id/eval-runs`,
      { schema: { params: IdParams, body: RunBody } },
      async (req, reply) => {
        const { workspaceId } = await getContext(app.container, req);
        const run = await runs.start(workspaceId, ownerOf(kind, req.params.id), req.body ?? {});
        return reply.status(202).send(run);
      },
    );

    app.get(
      `/${path}/:id/eval-overview`,
      { schema: { params: IdParams, querystring: OverviewQuery } },
      async (req) => {
        const { workspaceId } = await getContext(app.container, req);
        const days = req.query.days === 'all' ? 0 : Number(req.query.days);
        return queries.overview(workspaceId, ownerOf(kind, req.params.id), days);
      },
    );
  }

  app.get('/eval-cases/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return cases.get(workspaceId, req.params.id);
  });

  app.put(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: EvalCaseSaveInput } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.update(workspaceId, req.params.id, req.body);
    },
  );

  app.delete('/eval-cases/:id', { schema: { params: IdParams } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    await cases.delete(workspaceId, req.params.id);
    return reply.status(204).send();
  });

  app.post('/eval-cases/:id/confirm', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return cases.confirm(workspaceId, req.params.id);
  });

  app.get('/findings/:id/eval-draft', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return cases.draftFromFinding(workspaceId, req.params.id);
  });

  app.get('/eval-runs/active', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return queries.listActive(workspaceId);
  });

  app.get('/eval-runs/compare', { schema: { querystring: CompareQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return queries.compare(workspaceId, req.query.base, req.query.head);
  });

  app.get('/eval-runs/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return queries.getRun(workspaceId, req.params.id);
  });

  app.post('/eval-runs/:id/promote', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return queries.promote(workspaceId, req.params.id);
  });

  app.get('/eval-dashboard', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return queries.dashboard(workspaceId);
  });
}
