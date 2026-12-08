import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AttachmentsView,
  DocAttachedTo,
  DocAttachmentToggleBody,
  DocPathQuery,
  ProjectDocContent,
  ProjectDocList,
  RepoIdQuery,
  SetAttachmentsBody,
} from '@devdigest/shared/contracts/project-context.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { NotFoundError } from '../../platform/errors.js';
import { ProjectContextService } from './service.js';

/** 1,000 paths x 1,024 chars only just fits the default 1 MB limit; give the PUT owner routes 2 MB. */
const ATTACHMENTS_BODY_LIMIT = 2 * 1_048_576;

/**
 * Project Context. Thin delivery layer; document files are read-only (no write route).
 * There is deliberately no route returning resolved document text (service API only).
 *   GET  /repos/:id/project-context/docs          -> ProjectDocList
 *   GET  /repos/:id/project-context/doc?path=     -> ProjectDocContent
 *   GET  /repos/:id/project-context/attached-to?path= -> DocAttachedTo
 *   PUT  /repos/:id/project-context/attachments   -> DocAttachedTo
 *   GET|PUT /agents/:id/project-context           -> AttachmentsView
 *   GET|PUT /skills/:id/project-context           -> AttachmentsView
 */
export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new ProjectContextService(app.container);

  app.get(
    '/repos/:id/project-context/docs',
    { schema: { params: IdParams, response: { 200: ProjectDocList } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.listDocs(workspaceId, req.params.id);
    },
  );

  app.get(
    '/repos/:id/project-context/doc',
    { schema: { params: IdParams, querystring: DocPathQuery, response: { 200: ProjectDocContent } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const doc = await service.getDocContent(workspaceId, req.params.id, req.query.path);
      if (!doc) throw new NotFoundError('Document not found');
      return doc;
    },
  );

  app.get(
    '/repos/:id/project-context/attached-to',
    { schema: { params: IdParams, querystring: DocPathQuery, response: { 200: DocAttachedTo } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getAttachedTo(workspaceId, req.params.id, req.query.path);
    },
  );

  app.put(
    '/repos/:id/project-context/attachments',
    { schema: { params: IdParams, body: DocAttachmentToggleBody, response: { 200: DocAttachedTo } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.setDocAttachment(workspaceId, req.params.id, req.body);
    },
  );

  for (const [segment, kind] of [
    ['agents', 'agent'],
    ['skills', 'skill'],
  ] as const) {
    app.get(
      `/${segment}/:id/project-context`,
      { schema: { params: IdParams, querystring: RepoIdQuery, response: { 200: AttachmentsView } } },
      async (req) => {
        const { workspaceId } = await getContext(app.container, req);
        return service.getAttachments(workspaceId, kind, req.params.id, req.query.repoId);
      },
    );

    app.put(
      `/${segment}/:id/project-context`,
      {
        schema: { params: IdParams, body: SetAttachmentsBody, response: { 200: AttachmentsView } },
        bodyLimit: ATTACHMENTS_BODY_LIMIT,
      },
      async (req) => {
        const { workspaceId } = await getContext(app.container, req);
        return service.setAttachments(workspaceId, kind, req.params.id, req.body);
      },
    );
  }
}
