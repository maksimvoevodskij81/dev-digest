import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ConventionPatch,
  ConventionSkillMode,
  ConventionSkillsCreate,
} from '@devdigest/shared/contracts/conventions.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { ConventionsService } from './service.js';

const DraftQuery = z.object({ mode: ConventionSkillMode.default('single') });

/**
 * Conventions Extractor (L02 HW, spec §4.3). Thin delivery layer.
 *   POST  /repos/:id/conventions/extract       → ConventionList (one model call)
 *   GET   /repos/:id/conventions               → ConventionList (scan null = never scanned)
 *   PATCH /conventions/:id                     → Convention (accept / reject / edit rule)
 *   GET   /repos/:id/conventions/skill-draft   → ConventionSkillDraft[] (?mode=single|per-category; 422 if none accepted)
 *   POST  /repos/:id/conventions/skills        → 201 Skill[] (create or new version, one tx)
 */
export default async function conventionsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new ConventionsService(app.container);

  app.post('/repos/:id/conventions/extract', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.extract(workspaceId, req.params.id, req.log);
  });

  app.get('/repos/:id/conventions', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId, req.params.id);
  });

  app.patch(
    '/conventions/:id',
    { schema: { params: IdParams, body: ConventionPatch } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.patch(workspaceId, req.params.id, req.body);
    },
  );

  app.get(
    '/repos/:id/conventions/skill-draft',
    { schema: { params: IdParams, querystring: DraftQuery } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.skillDrafts(workspaceId, req.params.id, req.query.mode);
    },
  );

  app.post(
    '/repos/:id/conventions/skills',
    { schema: { params: IdParams, body: ConventionSkillsCreate } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const skills = await service.createSkills(workspaceId, req.params.id, req.body);
      reply.status(201);
      return skills;
    },
  );
}
