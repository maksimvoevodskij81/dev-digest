import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  SkillCreateInput,
  SkillImportRequest,
  SkillRestoreInput,
  SkillUpdateInput,
} from '@devdigest/shared/contracts/skills.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { SkillsService } from './service.js';
import { SKILL_IMPORT_BODY_LIMIT } from './constants.js';

/**
 * Skills module (Lab 2, spec §4.2). Thin delivery layer: context + one service call.
 *   GET    /skills                → SkillListItem[] (with agent_count, by name)
 *   POST   /skills                → 201 Skill (v1)
 *   POST   /skills/import         → SkillImportPreview (no DB write)
 *   GET    /skills/:id            → Skill
 *   PUT    /skills/:id            → Skill (body change → new version)
 *   DELETE /skills/:id            → 204
 *   GET    /skills/:id/versions   → SkillVersion[] (newest first)
 *   GET    /findings/:id/skill-draft → FindingSkillDraft (no write)
 *   POST   /skills/:id/restore    → Skill (restored body as a new version)
 */
export default async function skillsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new SkillsService(app.container);

  app.get('/skills', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId);
  });

  app.post('/skills', { schema: { body: SkillCreateInput } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.create(workspaceId, req.body);
    reply.status(201);
    return skill;
  });

  app.post(
    '/skills/import',
    { schema: { body: SkillImportRequest }, bodyLimit: SKILL_IMPORT_BODY_LIMIT },
    async (req) => {
    await getContext(app.container, req);
    return service.previewImport(req.body);
  });

  app.get('/skills/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.get(workspaceId, req.params.id);
  });

  app.put(
    '/skills/:id',
    { schema: { params: IdParams, body: SkillUpdateInput } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.update(workspaceId, req.params.id, req.body);
    },
  );

  app.delete('/skills/:id', { schema: { params: IdParams } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    await service.delete(workspaceId, req.params.id);
    return reply.status(204).send();
  });

  app.get('/findings/:id/skill-draft', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.findingDraft(workspaceId, req.params.id);
  });

  app.get('/skills/:id/versions', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.versions(workspaceId, req.params.id);
  });

  app.post(
    '/skills/:id/restore',
    { schema: { params: IdParams, body: SkillRestoreInput } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.restore(workspaceId, req.params.id, req.body.version);
    },
  );
}
