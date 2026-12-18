import { Router } from 'express';
import { z } from 'zod';
import { problemDraftSchema, problemHintInputSchema, problemListQuerySchema, problemRunInputSchema, problemSaveSchema } from '@starter/shared';
import { validateBody } from '../../../common/middleware/validate.js';
import { requireRole, type AuthUser } from '../../../infrastructure/auth/middleware.js';
import { downloadStorageObject } from '../../../infrastructure/storage/storage.js';
import { sendBinaryFile } from '../../../common/http/send-binary-file.js';
import type { ProblemService } from '../application/problem-service.js';

const id = z.uuid();
const identifierSchema = z.string().min(1).max(100);

export function problemRoutes(service: ProblemService, downloadFile: (path: string) => Promise<Buffer> = downloadStorageObject): Router {
  const router = Router();
  router.get('/', async (request, response) => {
    const query = problemListQuerySchema.parse(request.query);
    response.json({ success: true, data: await service.list(response.locals.user as AuthUser, query) });
  });
  router.get('/topics', async (request, response) => {
    const query = problemListQuerySchema.parse(request.query);
    response.json({ success: true, data: await service.topics(response.locals.user as AuthUser, query) });
  });
  router.post('/', requireRole('teacher', 'admin'), validateBody(problemDraftSchema), async (request, response) => {
    response.status(201).json({ success: true, data: await service.create(response.locals.user as AuthUser, request.body) });
  });
  router.get('/:identifier', async (request, response) => {
    response.json({ success: true, data: await service.detail(response.locals.user as AuthUser, identifierSchema.parse(request.params.identifier)) });
  });
  router.get('/:identifier/submissions', async (request, response) => {
    response.json({ success: true, data: await service.submissions(response.locals.user as AuthUser, identifierSchema.parse(request.params.identifier)) });
  });
  router.post('/:identifier/run', validateBody(problemRunInputSchema), async (request, response) => {
    response.json({ success: true, data: await service.run(response.locals.user as AuthUser, identifierSchema.parse(request.params.identifier), request.body.code, request.body.customInput) });
  });
  router.post('/:identifier/submit', validateBody(problemRunInputSchema), async (request, response) => {
    response.status(201).json({ success: true, data: await service.submit(response.locals.user as AuthUser, identifierSchema.parse(request.params.identifier), request.body.code) });
  });
  router.post('/:identifier/hint', validateBody(problemHintInputSchema), async (request, response) => {
    response.json({ success: true, data: await service.hint(response.locals.user as AuthUser, identifierSchema.parse(request.params.identifier), request.body) });
  });
  router.get('/:id/solution-file', requireRole('teacher', 'admin'), async (request, response) => {
    const file = await service.solutionFile(response.locals.user as AuthUser, id.parse(request.params.id));
    const content = await downloadFile(file.storagePath);
    sendBinaryFile(response, file.fileName, file.mimeType, content);
  });
  router.put('/:id', requireRole('teacher', 'admin'), validateBody(problemSaveSchema), async (request, response) => {
    response.json({ success: true, data: await service.save(response.locals.user as AuthUser, id.parse(request.params.id), request.body.expectedVersion, request.body.draft) });
  });
  router.post('/:id/publish', requireRole('teacher', 'admin'), validateBody(z.object({ expectedVersion: z.number().int().positive() })), async (request, response) => {
    response.json({ success: true, data: await service.publish(response.locals.user as AuthUser, id.parse(request.params.id), request.body.expectedVersion) });
  });
  router.post('/:id/archive', requireRole('teacher', 'admin'), async (request, response) => {
    response.json({ success: true, data: await service.archive(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  return router;
}
