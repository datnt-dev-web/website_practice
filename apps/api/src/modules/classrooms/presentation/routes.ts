import { Router } from 'express';
import { z } from 'zod';
import {
  classroomFileInputSchema,
  classroomInputSchema,
  classroomJoinSchema,
  classroomLiveSessionPermissionsSchema,
  classroomLiveSessionRunSchema,
  classroomLiveSessionStartSchema,
  classroomLiveSessionStateSchema,
  classroomPracticeEssayRunSchema,
  classroomProblemDraftSaveSchema,
  classroomPracticeInputSchema,
  classroomPracticeSubmitSchema,
  classroomPracticeTeacherGradeSchema,
  classroomTopicFilterInputSchema,
  classroomTopicInputSchema,
  classroomTopicProblemAssignSchema,
  classroomUpdateSchema,
} from '@starter/shared';
import { validateBody } from '../../../common/middleware/validate.js';
import { sendBinaryFile } from '../../../common/http/send-binary-file.js';
import { requireRole, type AuthUser } from '../../../infrastructure/auth/middleware.js';
import { downloadStorageObject } from '../../../infrastructure/storage/storage.js';
import { createDraftRateLimit } from './draft-rate-limit.js';
import type { ClassroomService } from '../application/classroom-service.js';

const id = z.uuid();
/** Tối đa số bài tập được hỏi trong một lần xem bản nháp của giáo viên. */
const MAX_DRAFT_PROBLEM_IDS = 50;
const problemIdsQuery = z.string().transform((value) => value.split(',')).pipe(z.array(z.uuid()).min(1).max(MAX_DRAFT_PROBLEM_IDS));

export function classroomRoutes(
  service: ClassroomService,
  downloadFile: (path: string) => Promise<Buffer> = downloadStorageObject,
): Router {
  const router = Router();
  const draftRateLimit = createDraftRateLimit();
  router.get('/', async (_request, response) => response.json({ success: true, data: await service.list(response.locals.user as AuthUser) }));
  router.post('/', requireRole('teacher', 'admin'), validateBody(classroomInputSchema), async (request, response) => {
    response.status(201).json({ success: true, data: await service.create(response.locals.user as AuthUser, request.body) });
  });
  router.post('/join', requireRole('student'), validateBody(classroomJoinSchema), async (request, response) => {
    response.json({ success: true, data: await service.join(response.locals.user as AuthUser, request.body.joinCode) });
  });
  router.get('/:id', async (request, response) => response.json({ success: true, data: await service.find(response.locals.user as AuthUser, id.parse(request.params.id)) }));
  router.patch('/:id', requireRole('teacher', 'admin'), validateBody(classroomUpdateSchema), async (request, response) => {
    response.json({ success: true, data: await service.update(response.locals.user as AuthUser, id.parse(request.params.id), request.body) });
  });
  router.post('/:id/rotate-code', requireRole('teacher', 'admin'), async (request, response) => {
    response.json({ success: true, data: await service.rotateCode(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  router.get('/:id/members', requireRole('teacher', 'admin'), async (request, response) => {
    response.json({ success: true, data: await service.members(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  router.patch('/:id/members/:memberId', requireRole('teacher', 'admin'), validateBody(z.object({ status: z.enum(['active', 'rejected', 'removed']), reason: z.string().trim().max(500).nullable().optional() }).refine((value) => value.status !== 'removed' || Boolean(value.reason), 'A reason is required when removing a member')), async (request, response) => {
    await service.changeMember(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.memberId), request.body.status, request.body.reason ?? null);
    response.json({ success: true, data: { status: request.body.status } });
  });

  router.get('/:id/files', async (request, response) => {
    response.json({ success: true, data: await service.listFiles(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  router.post('/:id/files', requireRole('teacher', 'admin'), validateBody(classroomFileInputSchema), async (request, response) => {
    response.status(201).json({ success: true, data: await service.createFile(response.locals.user as AuthUser, id.parse(request.params.id), request.body) });
  });
  router.get('/:id/files/:fileId/download', async (request, response) => {
    const file = await service.downloadFileMeta(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.fileId));
    const content = await downloadFile(file.storagePath);
    sendBinaryFile(response, file.fileName, file.mimeType, content);
  });
  router.delete('/:id/files/:fileId', requireRole('teacher', 'admin'), async (request, response) => {
    await service.deleteFile(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.fileId));
    response.status(204).send();
  });

  router.get('/:id/practice-sets', async (request, response) => {
    response.json({ success: true, data: await service.listPracticeSets(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  router.post('/:id/practice-sets', requireRole('teacher', 'admin'), validateBody(classroomPracticeInputSchema), async (request, response) => {
    response.status(201).json({ success: true, data: await service.createPracticeSet(response.locals.user as AuthUser, id.parse(request.params.id), request.body) });
  });
  router.patch('/:id/practice-sets/:setId', requireRole('teacher', 'admin'), validateBody(classroomPracticeInputSchema), async (request, response) => {
    response.json({ success: true, data: await service.updatePracticeSet(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.setId), request.body) });
  });
  router.post('/:id/practice-sets/:setId/run-essay', validateBody(classroomPracticeEssayRunSchema), async (request, response) => {
    response.json({
      success: true,
      data: await service.runPracticeEssay(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.setId), request.body),
    });
  });
  router.post('/:id/practice-sets/:setId/submit', validateBody(classroomPracticeSubmitSchema), async (request, response) => {
    response.json({
      success: true,
      data: await service.submitPracticeSet(
        response.locals.user as AuthUser,
        id.parse(request.params.id),
        id.parse(request.params.setId),
        request.body.answers,
        request.body.essayCodes,
      ),
    });
  });
  router.get('/:id/results', requireRole('teacher', 'admin'), async (request, response) => {
    response.json({ success: true, data: await service.resultsOverview(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  router.get('/:id/practice-sets/:setId/my-submission', async (request, response) => {
    response.json({
      success: true,
      data: await service.myPracticeSubmission(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.setId)),
    });
  });
  router.get('/:id/practice-sets/:setId/submissions', requireRole('teacher', 'admin'), async (request, response) => {
    response.json({
      success: true,
      data: await service.practiceSetSubmissions(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.setId)),
    });
  });
  router.patch('/:id/practice-sets/:setId/submissions/:submissionId', requireRole('teacher', 'admin'), validateBody(classroomPracticeTeacherGradeSchema), async (request, response) => {
    response.json({
      success: true,
      data: await service.gradePracticeSubmission(
        response.locals.user as AuthUser,
        id.parse(request.params.id),
        id.parse(request.params.setId),
        id.parse(request.params.submissionId),
        request.body.teacherScore,
        request.body.teacherFeedback,
      ),
    });
  });
  router.delete('/:id/practice-sets/:setId', requireRole('teacher', 'admin'), async (request, response) => {
    await service.deletePracticeSet(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.setId));
    response.status(204).send();
  });

  router.get('/:id/topics', async (request, response) => {
    response.json({ success: true, data: await service.topicOverview(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  router.post('/:id/topics', requireRole('teacher', 'admin'), validateBody(classroomTopicInputSchema), async (request, response) => {
    response.status(201).json({ success: true, data: await service.createTopic(response.locals.user as AuthUser, id.parse(request.params.id), request.body.name) });
  });
  router.patch('/:id/topics/:topicId', requireRole('teacher', 'admin'), validateBody(classroomTopicInputSchema), async (request, response) => {
    response.json({ success: true, data: await service.renameTopic(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.topicId), request.body.name) });
  });
  router.delete('/:id/topics/:topicId', requireRole('teacher', 'admin'), async (request, response) => {
    await service.deleteTopic(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.topicId));
    response.status(204).send();
  });
  router.put('/:id/problems/topic', requireRole('teacher', 'admin'), validateBody(classroomTopicProblemAssignSchema), async (request, response) => {
    await service.assignProblemToTopic(response.locals.user as AuthUser, id.parse(request.params.id), request.body.problemId, request.body.topicId ?? null);
    response.json({ success: true, data: { assigned: true } });
  });
  router.delete('/:id/problems/:problemId', requireRole('teacher', 'admin'), async (request, response) => {
    await service.removeProblemFromClassroom(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.problemId));
    response.status(204).send();
  });
  router.get('/:id/topic-filter', async (request, response) => {
    response.json({ success: true, data: await service.topicFilter(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  router.put('/:id/topic-filter', validateBody(classroomTopicFilterInputSchema), async (request, response) => {
    response.json({ success: true, data: await service.saveTopicFilter(response.locals.user as AuthUser, id.parse(request.params.id), request.body) });
  });

  router.get('/:id/problem-drafts', draftRateLimit, requireRole('teacher', 'admin'), async (request, response) => {
    const problemIds = problemIdsQuery.parse(request.query.problemIds);
    response.json({ success: true, data: await service.listProblemDrafts(response.locals.user as AuthUser, id.parse(request.params.id), problemIds) });
  });
  router.get('/:id/problems/:problemId/drafts/:userId', draftRateLimit, async (request, response) => {
    response.json({ success: true, data: await service.problemDraft(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.problemId), id.parse(request.params.userId)) });
  });
  router.put('/:id/problems/:problemId/drafts/:userId', draftRateLimit, validateBody(classroomProblemDraftSaveSchema), async (request, response) => {
    response.json({ success: true, data: await service.saveProblemDraft(response.locals.user as AuthUser, id.parse(request.params.id), id.parse(request.params.problemId), id.parse(request.params.userId), request.body) });
  });
  router.get('/:id/live-session', async (request, response) => {
    response.json({ success: true, data: await service.liveSession(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  router.post('/:id/live-session/start', requireRole('teacher', 'admin'), validateBody(classroomLiveSessionStartSchema), async (request, response) => {
    response.json({ success: true, data: await service.startLiveSession(response.locals.user as AuthUser, id.parse(request.params.id), request.body) });
  });
  router.post('/:id/live-session/end', requireRole('teacher', 'admin'), async (request, response) => {
    response.json({ success: true, data: await service.endLiveSession(response.locals.user as AuthUser, id.parse(request.params.id)) });
  });
  router.put('/:id/live-session/permissions', requireRole('teacher', 'admin'), validateBody(classroomLiveSessionPermissionsSchema), async (request, response) => {
    response.json({ success: true, data: await service.updateLiveSessionPermissions(response.locals.user as AuthUser, id.parse(request.params.id), request.body.editorUserIds) });
  });
  router.patch('/:id/live-session/state', validateBody(classroomLiveSessionStateSchema), async (request, response) => {
    response.json({ success: true, data: await service.saveLiveSessionState(response.locals.user as AuthUser, id.parse(request.params.id), request.body) });
  });
  router.post('/:id/live-session/run', validateBody(classroomLiveSessionRunSchema), async (request, response) => {
    response.json({ success: true, data: await service.runLiveSession(response.locals.user as AuthUser, id.parse(request.params.id), request.body) });
  });

  return router;
}
