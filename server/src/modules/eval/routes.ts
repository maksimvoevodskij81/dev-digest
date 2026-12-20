import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalCaseSaveInput,
  EvalRunAllInput,
  EvalRunCreateInput,
  type EvalEstimateQuery,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { EvalCaseService } from './case-service.js';
import { EvalRunService } from './run-service.js';
import { EvalEstimateService } from './estimate-service.js';
import { EvalBatchService } from './batch-service.js';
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
 *   GET        /agents/:id/eval-estimate, /skills/:id/eval-estimate (?trials=&case_ids=a,b&host_agent_id=)
 *   GET        /eval-run-all/plan · POST /eval-run-all {confirm:true} → 202
 *   GET        /eval-batches/current (0 or 1 item) · /eval-batches/:id
 * Static `/eval-runs/active` and `/eval-runs/compare` are matched before `/eval-runs/:id`
 * by find-my-way (static segments win), and `:id` is a uuid anyway.
 */

const CompareQuery = z.object({ base: z.string().uuid(), head: z.string().uuid() });
/** Optional owner for an external finding (agent findings ignore it). Both or neither are usable. */
const EvalDraftQuery = z.object({
  owner_kind: z.enum(['agent', 'skill']).optional(),
  owner_id: z.string().uuid().optional(),
});
const OverviewQuery = z.object({
  days: z.enum(['7', '30', '90', 'all']).default('30'),
});
/** Body is optional: the client may send `{}` or nothing at all (Fastify then gives null). */
/** Estimate querystring: `case_ids` is comma separated; output matches `EvalEstimateQuery`. */
const EstimateQuery = z
  .object({
    trials: z.coerce.number().int().min(1).max(5).optional(),
    case_ids: z.string().optional(),
    host_agent_id: z.string().uuid().optional(),
  })
  .transform((q, ctx): EvalEstimateQuery => {
    const out: EvalEstimateQuery = {};
    if (q.trials !== undefined) out.trials = q.trials;
    if (q.host_agent_id !== undefined) out.host_agent_id = q.host_agent_id;
    if (q.case_ids) {
      const ids = q.case_ids.split(',').map((x) => x.trim()).filter(Boolean);
      const bad = ids.find((x) => !z.string().uuid().safeParse(x).success);
      if (bad !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['case_ids'], message: 'case_ids must be uuids' });
        return z.NEVER;
      }
      out.case_ids = ids;
    }
    return out;
  });
/** Run all body: `{ confirm: true }` is REQUIRED (no body or confirm:false -> 422, no service call). */
const RunAllBody = EvalRunAllInput;
const RunBody = EvalRunCreateInput.nullish();

export default async function evalRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const cases = new EvalCaseService(app.container);
  // Composition point: the estimator is injected so runs and batches store a quote (SA-2).
  const estimates = new EvalEstimateService(app.container);
  const runs = new EvalRunService(app.container, { logger: app.log, estimator: estimates.forScope });
  const batches = new EvalBatchService(app.container, {
    runs,
    estimator: estimates.forScope,
    logger: app.log,
  });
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
      `/${path}/:id/eval-estimate`,
      { schema: { params: IdParams, querystring: EstimateQuery } },
      async (req) => {
        const { workspaceId } = await getContext(app.container, req);
        return estimates.estimate(workspaceId, ownerOf(kind, req.params.id), req.query);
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

  app.get('/findings/:id/eval-draft', { schema: { params: IdParams, querystring: EvalDraftQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const { owner_kind, owner_id } = req.query;
    const owner: OwnerRef | undefined = owner_kind && owner_id ? { kind: owner_kind, id: owner_id } : undefined;
    return cases.draftFromFinding(workspaceId, req.params.id, owner);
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

  app.get('/eval-run-all/plan', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return estimates.planRunAll(workspaceId);
  });

  app.post('/eval-run-all', { schema: { body: RunAllBody } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    return reply.status(202).send(await batches.confirm(workspaceId));
  });

  // Static `current` is registered before `:id` (and `:id` is a uuid anyway).
  app.get('/eval-batches/current', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return batches.current(workspaceId);
  });

  app.get('/eval-batches/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return batches.get(workspaceId, req.params.id);
  });
}
