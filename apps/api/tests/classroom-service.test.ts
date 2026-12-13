import { describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import { PROBLEM_DRAFT_MAX_CODE_LENGTH, classroomPracticeInputSchema } from '@starter/shared';
import { ClassroomService } from '../src/modules/classrooms/application/classroom-service.js';
import type { ClassroomPracticeRecord, ClassroomRecord, ClassroomRepository } from '../src/modules/classrooms/domain/classroom-repository.js';
import type { AuthUser } from '../src/infrastructure/auth/middleware.js';
import type { PythonRunner } from '../src/infrastructure/judge/python-runner.js';
import { DRAFT_IP_RATE_LIMIT_PER_MINUTE, DRAFT_RATE_LIMIT_PER_MINUTE } from '../src/modules/classrooms/presentation/draft-rate-limit.js';
import { createApp } from '../src/app/app.js';

const owner: AuthUser = { id: '00000000-0000-4000-8000-000000000001', email: 'teacher@example.test', role: 'member', roles: ['student', 'teacher'] };
const student: AuthUser = { id: '00000000-0000-4000-8000-000000000002', email: 'student@example.test', role: 'member', roles: ['student'] };
const outsider: AuthUser = { id: '00000000-0000-4000-8000-000000000003', email: 'other@example.test', role: 'member', roles: ['student', 'teacher'] };
const classroom: ClassroomRecord = {
  id: '00000000-0000-4000-8000-000000000004', ownerId: owner.id, name: 'Python 11A', classCode: '11A',
  schoolYear: '2026-2027', description: null, joinPolicy: 'approval', status: 'active', joinCodeHash: 'private',
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
};

function repository(): ClassroomRepository {
  return {
    list: vi.fn(async () => [classroom]), find: vi.fn(async () => classroom), findByCodeHash: vi.fn(async () => classroom),
    create: vi.fn(async () => classroom), update: vi.fn(async () => classroom), rotateCode: vi.fn(async () => undefined),
    memberStatus: vi.fn(async (_id, userId) => userId === student.id ? 'active' as const : null),
    join: vi.fn(async () => 'pending' as const), members: vi.fn(async () => []), changeMember: vi.fn(async () => 'updated' as const),
    listFiles: vi.fn(async () => []),
    findFile: vi.fn(async () => null),
    createFile: vi.fn(async (_cid, ownerId, input) => ({ id: '00000000-0000-4000-8000-000000000011', classroomId: classroom.id, ownerId, title: input.title, file: input.file, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })),
    deleteFile: vi.fn(async () => true),
    listPracticeSets: vi.fn(async () => []),
    findPracticeSet: vi.fn(async () => null),
    problemsBelongToClassroom: vi.fn(async () => true),
    createPracticeSet: vi.fn(async (_cid, ownerId, input) => ({ id: '00000000-0000-4000-8000-000000000012', classroomId: classroom.id, ownerId, ...input, problems: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })),
    updatePracticeSet: vi.fn(async (_cid, setId, input) => ({ id: setId, classroomId: classroom.id, ownerId: owner.id, ...input, problems: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })),
    deletePracticeSet: vi.fn(async () => true),
    findPublishedProblemDraft: vi.fn(async () => null),
    listPracticeSubmissions: vi.fn(async () => new Map()),
    countPracticeSubmissionsForUser: vi.fn(async () => 0),
    findPracticeSubmissionForUser: vi.fn(async () => null),
    listPracticeSetStudentSubmissions: vi.fn(async () => []),
    gradePracticeSubmission: vi.fn(async () => null),
    getResultsOverview: vi.fn(async () => ({ students: [], problems: [], practiceSets: [] })),
    savePracticeSubmission: vi.fn(async () => undefined),
    getTopicOverview: vi.fn(async () => ({ topics: [], unassignedCount: 0, totalProblems: 0 })),
    createTopic: vi.fn(async (classroomId, _actorId, name) => ({
      id: '00000000-0000-4000-8000-000000000055',
      classroomId,
      name,
      sortOrder: 0,
      problemCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })),
    renameTopic: vi.fn(async (classroomId, topicId, name) => ({
      id: topicId,
      classroomId,
      name,
      sortOrder: 0,
      problemCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })),
    deleteTopic: vi.fn(async () => true),
    assignProblemToTopic: vi.fn(async () => undefined),
    removeProblemFromClassroom: vi.fn(async () => true),
    getTopicFilter: vi.fn(async () => ({ mode: 'all' as const, topicId: null, searchText: '' })),
    saveTopicFilter: vi.fn(async (_cid, _uid, input) => ({
      mode: input.mode,
      topicId: input.mode === 'topic' ? input.topicId : null,
      searchText: input.searchText,
    })),
    getLiveSession: vi.fn(async (classroomId) => ({
      classroomId,
      status: 'active' as const,
      title: 'Phiên code trực tiếp',
      problemId: null,
      code: 'print(1)',
      yjsState: null,
      editorUserIds: [],
      lastRunOutput: null,
      startedBy: owner.id,
      updatedAt: new Date().toISOString(),
    })),
    startLiveSession: vi.fn(async (classroomId, actorId, input, initialCode) => ({
      classroomId,
      status: 'active' as const,
      title: input.title,
      problemId: input.problemId,
      code: initialCode ?? 'print(1)',
      yjsState: null,
      editorUserIds: [],
      lastRunOutput: null,
      startedBy: actorId,
      updatedAt: new Date().toISOString(),
    })),
    endLiveSession: vi.fn(async (classroomId) => ({
      classroomId,
      status: 'ended' as const,
      title: 'Phiên code trực tiếp',
      problemId: null,
      code: 'print(1)',
      yjsState: null,
      editorUserIds: [],
      lastRunOutput: null,
      startedBy: owner.id,
      updatedAt: new Date().toISOString(),
    })),
    updateLiveSessionPermissions: vi.fn(async (classroomId, editorUserIds) => ({
      classroomId,
      status: 'active' as const,
      title: 'Phiên code trực tiếp',
      problemId: null,
      code: 'print(1)',
      yjsState: null,
      editorUserIds,
      lastRunOutput: null,
      startedBy: owner.id,
      updatedAt: new Date().toISOString(),
    })),
    saveLiveSessionState: vi.fn(async (classroomId, input) => ({
      classroomId,
      status: 'active' as const,
      title: 'Phiên code trực tiếp',
      problemId: null,
      code: input.code,
      yjsState: input.yjsState ?? null,
      editorUserIds: [],
      lastRunOutput: null,
      startedBy: owner.id,
      updatedAt: new Date().toISOString(),
    })),
    saveLiveSessionRunResult: vi.fn(async (classroomId, result) => ({
      classroomId,
      status: 'active' as const,
      title: 'Phiên code trực tiếp',
      problemId: null,
      code: 'print(1)',
      yjsState: null,
      editorUserIds: [],
      lastRunOutput: result,
      startedBy: owner.id,
      updatedAt: new Date().toISOString(),
    })),
    findProblemDraft: vi.fn(async () => null),
    upsertProblemDraft: vi.fn(async (classroomId, problemId, userId, input) => ({
      classroomId,
      problemId,
      userId,
      email: '',
      code: input.code,
      yjsState: input.yjsState,
      updatedAt: new Date().toISOString(),
    })),
  };
}

describe('classroom authorization', () => {
  it('hides class details and member lists from unrelated teachers', async () => {
    const service = new ClassroomService(repository());
    await expect(service.find(outsider, classroom.id)).rejects.toMatchObject({ status: 404 });
    await expect(service.members(outsider, classroom.id)).rejects.toMatchObject({ status: 404 });
  });
  it('allows members to see their class but never returns the join code hash', async () => {
    const service = new ClassroomService(repository());
    const result = await service.find(student, classroom.id);
    expect(result).toMatchObject({ id: classroom.id, memberStatus: 'active' });
    expect(result).not.toHaveProperty('joinCodeHash');
  });
  it('does not let a removed student rejoin with an old code', async () => {
    const storage = repository();
    storage.join = vi.fn(async () => 'removed' as const);
    await expect(new ClassroomService(storage).join(student, 'AABBCCDDEEFF')).rejects.toMatchObject({ status: 403 });
  });
  it('rejects creation by a student at the HTTP boundary', async () => {
    const app = createApp({ auth: (_request, response, next) => { response.locals.user = student; next(); }, classrooms: new ClassroomService(repository()) });
    const result = await supertest(app).post('/api/v1/classrooms').send({ name: 'Other', classCode: '11B', schoolYear: '2026-2027' });
    expect(result.status).toBe(403);
  });
  it('validates removal reason before reaching storage', async () => {
    const storage = repository();
    const app = createApp({ auth: (_request, response, next) => { response.locals.user = owner; next(); }, classrooms: new ClassroomService(storage) });
    const result = await supertest(app).patch(`/api/v1/classrooms/${classroom.id}/members/${student.id}`).send({ status: 'removed' });
    expect(result.status).toBe(400);
    expect(storage.changeMember).not.toHaveBeenCalled();
  });

  it('controls classroom file and practice set access by membership and ownership', async () => {
    const storage = repository();
    const service = new ClassroomService(storage);
    const pendingStudent: AuthUser = { ...student, id: '00000000-0000-4000-8000-000000000099' };
    await expect(service.listFiles(pendingStudent, classroom.id)).rejects.toMatchObject({ status: 404 });
    await expect(service.listPracticeSets(pendingStudent, classroom.id)).rejects.toMatchObject({ status: 404 });
    await expect(service.listFiles(student, classroom.id)).resolves.toEqual([]);
    await expect(service.listPracticeSets(student, classroom.id)).resolves.toEqual([]);

    const studentApp = createApp({ auth: (_req, res, next) => { res.locals.user = student; next(); }, classrooms: service });
    expect((await supertest(studentApp).post(`/api/v1/classrooms/${classroom.id}/files`).send({
      title: 'Doc', file: { format: 'markdown', fileName: 'a.md', contentMd: '# Hi' },
    })).status).toBe(403);
    expect((await supertest(studentApp).post(`/api/v1/classrooms/${classroom.id}/practice-sets`).send({
      title: 'Test', durationMinutes: 30, problemIds: ['00000000-0000-4000-8000-000000000005'],
    })).status).toBe(403);

    storage.problemsBelongToClassroom = vi.fn(async () => false);
    const ownerApp = createApp({ auth: (_req, res, next) => { res.locals.user = owner; next(); }, classrooms: service });
    expect((await supertest(ownerApp).post(`/api/v1/classrooms/${classroom.id}/practice-sets`).send({
      title: 'Test', durationMinutes: 30, problemIds: ['00000000-0000-4000-8000-000000000005'],
    })).status).toBe(400);
  });

  it('strips MCQ answers from student view, grades on submit, and rejects closed sets', async () => {
    const mcqId = '00000000-0000-4000-8000-000000000021';
    const essayId = '00000000-0000-4000-8000-000000000022';
    const setRecord: ClassroomPracticeRecord = {
      id: '00000000-0000-4000-8000-000000000012',
      classroomId: classroom.id,
      ownerId: owner.id,
      title: 'Đề hỗn hợp',
      description: 'Trắc nghiệm + Tự luận',
      durationMinutes: 30,
      status: 'open',
      problemIds: [],
      questions: [
        {
          id: mcqId,
          type: 'mcq',
          promptMd: 'Độ phức tạp của Bubble Sort?',
          options: ['O(n)', 'O(n^2)'],
          correctIndex: 1,
          explanation: 'Hai vòng lặp lồng nhau.',
          points: 2,
        },
        {
          id: essayId,
          type: 'essay',
          title: 'Cài đặt Bubble Sort',
          promptMd: 'Sắp xếp mảng tăng dần.',
          starterCode: 'def sort(a):\n    pass\n',
          points: 5,
          sourceProblemId: null,
        },
      ],
      problems: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const runner: PythonRunner = {
      evaluateProblem: vi.fn(async () => ({
        status: 'passed', passedCount: 1, totalCount: 1, score: 1, maxScore: 1, durationMs: 5, compileError: null, cases: [],
      })),
      runFreeform: vi.fn(async () => ({ passed: true, stdout: 'ok\n', error: null, durationMs: 5 })),
    };

    const storage = repository();
    storage.listPracticeSets = vi.fn(async () => [setRecord]);
    storage.findPracticeSet = vi.fn(async () => setRecord);
    const service = new ClassroomService(storage, runner);

    const studentView = await service.listPracticeSets(student, classroom.id);
    expect(studentView[0]?.myStatus).toBe('not_started');
    expect(studentView[0]?.questions[0]).toMatchObject({ id: mcqId, type: 'mcq', points: 2 });
    expect(studentView[0]?.questions[0]).not.toHaveProperty('correctIndex');
    expect(studentView[0]?.questions[0]).not.toHaveProperty('explanation');

    const teacherView = await service.listPracticeSets(owner, classroom.id);
    expect(teacherView[0]?.questions[0]).toMatchObject({ correctIndex: 1, explanation: 'Hai vòng lặp lồng nhau.' });

    const essayRun = await service.runPracticeEssay(student, classroom.id, setRecord.id, {
      questionId: essayId,
      code: 'print("ok")',
      customInput: '',
    });
    expect(essayRun).toMatchObject({ questionId: essayId, status: 'executed', stdout: 'ok\n' });

    const grade = await service.submitPracticeSet(student, classroom.id, setRecord.id, {
      [mcqId]: 1,
    }, { [essayId]: 'def sort(a):\n    return a\n' });
    expect(grade).toMatchObject({
      score: 2,
      maxScore: 2,
      correctCount: 1,
      totalMcq: 1,
      essayPassedCount: 1,
      essayTotal: 1,
      results: [
        {
          questionId: mcqId,
          selectedIndex: 1,
          correctIndex: 1,
          isCorrect: true,
          explanation: 'Hai vòng lặp lồng nhau.',
          points: 2,
        },
      ],
    });
    expect(storage.savePracticeSubmission).toHaveBeenCalledTimes(1);

    storage.listPracticeSubmissions = vi.fn(async () => new Map([
      [setRecord.id, {
        submittedAt: grade.submittedAt,
        score: 2,
        maxScore: 2,
        correctCount: 1,
        totalMcq: 1,
        essayPassedCount: 1,
        essayTotal: 1,
      }],
    ]));
    const afterSubmitView = await service.listPracticeSets(student, classroom.id);
    expect(afterSubmitView[0]?.myStatus).toBe('submitted');

    const studentSubmitApp = createApp({ auth: (_req, res, next) => { res.locals.user = student; next(); }, classrooms: service });
    const httpSubmit = await supertest(studentSubmitApp)
      .post(`/api/v1/classrooms/${classroom.id}/practice-sets/${setRecord.id}/submit`)
      .send({ answers: { [mcqId]: 1 }, essayCodes: { [essayId]: 'print(1)' } });
    expect(httpSubmit.status).toBe(200);
    expect(httpSubmit.body.data).toMatchObject({ score: 2, maxScore: 2, correctCount: 1, totalMcq: 1 });

    storage.findPracticeSet = vi.fn(async () => ({ ...setRecord, status: 'closed' }));
    await expect(
      service.submitPracticeSet(student, classroom.id, setRecord.id, { [mcqId]: 1 }),
    ).rejects.toMatchObject({ status: 409, message: 'Practice set is closed' });

    storage.findPracticeSet = vi.fn(async () => ({
      ...setRecord,
      dueAt: '2020-01-01T00:00:00.000Z',
    }));
    await expect(
      service.submitPracticeSet(student, classroom.id, setRecord.id, { [mcqId]: 1 }),
    ).rejects.toMatchObject({ status: 409, message: 'Practice set deadline has passed' });

    storage.findPracticeSet = vi.fn(async () => ({ ...setRecord, maxAttempts: 1 }));
    storage.countPracticeSubmissionsForUser = vi.fn(async () => 1);
    await expect(
      service.submitPracticeSet(student, classroom.id, setRecord.id, { [mcqId]: 1 }),
    ).rejects.toMatchObject({ status: 409, message: 'Maximum attempts reached' });

    await expect(service.myPracticeSubmission(student, classroom.id, setRecord.id)).rejects.toMatchObject({ status: 404 });
    storage.findPracticeSubmissionForUser = vi.fn(async () => ({
      submissionId: '00000000-0000-4000-8000-000000000077',
      practiceSetId: setRecord.id,
      submittedAt: grade.submittedAt,
      attemptNumber: 1,
      score: 2,
      maxScore: 2,
      correctCount: 1,
      totalMcq: 1,
      essayPassedCount: 1,
      essayTotal: 1,
      teacherScore: 9,
      teacherFeedback: 'Tốt',
      gradedAt: grade.submittedAt,
      mcqAnswers: { [mcqId]: 1 },
      essayCodes: { [essayId]: 'print(1)' },
      results: grade.results,
      essayResults: grade.essayResults,
    }));
    const review = await service.myPracticeSubmission(student, classroom.id, setRecord.id);
    expect(review.teacherScore).toBe(9);
    expect(review.results[0]?.correctIndex).toBe(1);

    await expect(service.resultsOverview(student, classroom.id)).rejects.toMatchObject({ status: 404 });
    expect(await service.resultsOverview(owner, classroom.id)).toEqual({ students: [], problems: [], practiceSets: [] });
  });

  it('validates mixed practice set schema constraints', () => {
    const emptyResult = classroomPracticeInputSchema.safeParse({
      title: 'Empty set',
      questions: [],
      problemIds: [],
    });
    expect(emptyResult.success).toBe(false);

    const outOfRangeMcq = classroomPracticeInputSchema.safeParse({
      title: 'Invalid MCQ',
      questions: [
        {
          id: '00000000-0000-4000-8000-000000000031',
          type: 'mcq',
          promptMd: 'Chọn đáp án',
          options: ['A', 'B'],
          correctIndex: 2,
        },
      ],
    });
    expect(outOfRangeMcq.success).toBe(false);
  });

  it('quản lý chủ đề lớp và lưu bộ lọc chủ đề theo từng người dùng', async () => {
    const repo = repository();
    const service = new ClassroomService(repo);
    const topicId = '00000000-0000-4000-8000-000000000055';
    const problemId = '00000000-0000-4000-8000-000000000066';

    await expect(service.createTopic(student, classroom.id, 'Vòng lặp')).rejects.toMatchObject({ status: 404 });
    await expect(service.createTopic(outsider, classroom.id, 'Vòng lặp')).rejects.toMatchObject({ status: 404 });

    const created = await service.createTopic(owner, classroom.id, 'Vòng lặp');
    expect(created.name).toBe('Vòng lặp');

    await service.assignProblemToTopic(owner, classroom.id, problemId, topicId);
    expect(repo.assignProblemToTopic).toHaveBeenCalledWith(classroom.id, problemId, topicId, owner.id, false);

    const overview = await service.topicOverview(student, classroom.id);
    expect(overview).toEqual({ topics: [], unassignedCount: 0, totalProblems: 0 });
    expect(repo.getTopicOverview).toHaveBeenCalledWith(classroom.id, false);

    await service.topicOverview(owner, classroom.id);
    expect(repo.getTopicOverview).toHaveBeenCalledWith(classroom.id, true);

    const studentApp = createApp({
      auth: (_req, res, next) => { res.locals.user = student; next(); },
      classrooms: service,
    });
    expect((await supertest(studentApp).post(`/api/v1/classrooms/${classroom.id}/topics`).send({ name: 'Hàm' })).status).toBe(403);
    expect((await supertest(studentApp).put(`/api/v1/classrooms/${classroom.id}/topic-filter`).send({ mode: 'topic', topicId: null })).status).toBe(400);

    const savedFilter = await supertest(studentApp)
      .put(`/api/v1/classrooms/${classroom.id}/topic-filter`)
      .send({ mode: 'topic', topicId, searchText: 'vòng' });
    expect(savedFilter.status).toBe(200);
    expect(savedFilter.body.data).toEqual({ mode: 'topic', topicId, searchText: 'vòng' });
  });

  it('kiểm soát quyền phòng code trực tiếp (Google Docs mode)', async () => {
    const repo = repository();
    const runner: PythonRunner = {
      evaluateProblem: vi.fn(),
      runFreeform: vi.fn(async () => ({ passed: true, stdout: 'hello\n', error: null, durationMs: 5 })),
    };
    const service = new ClassroomService(repo, runner);

    await expect(
      service.saveLiveSessionState(student, classroom.id, { code: 'print(2)', yjsState: null }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    await expect(
      service.runLiveSession(student, classroom.id, { code: 'print(2)', customInput: '' }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    vi.mocked(repo.getLiveSession).mockResolvedValueOnce({
      classroomId: classroom.id,
      status: 'active',
      title: 'Live',
      problemId: null,
      code: 'print(1)',
      yjsState: null,
      editorUserIds: [student.id],
      lastRunOutput: null,
      startedBy: owner.id,
      updatedAt: new Date().toISOString(),
    });
    const updated = await service.saveLiveSessionState(student, classroom.id, {
      code: 'print("student")',
      yjsState: 'AQID',
    });
    expect(updated.code).toBe('print("student")');

    const studentApp = createApp({
      auth: (_req, res, next) => { res.locals.user = student; next(); },
      classrooms: service,
    });
    expect(
      (await supertest(studentApp).post(`/api/v1/classrooms/${classroom.id}/live-session/start`).send({ title: 'Test' })).status,
    ).toBe(403);
    expect(
      (await supertest(studentApp).put(`/api/v1/classrooms/${classroom.id}/live-session/permissions`).send({ editorUserIds: [student.id] })).status,
    ).toBe(403);
  });
});

describe('classroom problem drafts', () => {
  const problemId = '00000000-0000-4000-8000-000000000066';
  const draft = { code: 'print(1)', yjsState: null };
  const asUser = (user: AuthUser, service: ClassroomService) => createApp({
    auth: (_req, res, next) => { res.locals.user = user; next(); },
    classrooms: service,
  });

  it('student saves own draft', async () => {
    const repo = repository();
    const service = new ClassroomService(repo);
    await service.saveProblemDraft(student, classroom.id, problemId, student.id, draft);
    expect(repo.upsertProblemDraft).toHaveBeenCalledWith(classroom.id, problemId, student.id, draft);
    await expect(service.problemDraft(student, classroom.id, problemId, student.id)).resolves.toBeNull();
  });

  it("student cannot read or save another user's draft", async () => {
    const repo = repository();
    const service = new ClassroomService(repo);
    await expect(service.problemDraft(student, classroom.id, problemId, owner.id)).rejects.toMatchObject({ status: 404 });
    await expect(service.saveProblemDraft(student, classroom.id, problemId, owner.id, draft)).rejects.toMatchObject({ status: 404 });
    expect(repo.upsertProblemDraft).not.toHaveBeenCalled();
  });

  it("teacher saves an active student's draft but not a non-member's", async () => {
    const repo = repository();
    const service = new ClassroomService(repo);
    await service.saveProblemDraft(owner, classroom.id, problemId, student.id, draft);
    expect(repo.upsertProblemDraft).toHaveBeenCalledWith(classroom.id, problemId, student.id, draft);
    await expect(service.problemDraft(owner, classroom.id, problemId, student.id)).resolves.toBeNull();
    await expect(service.saveProblemDraft(owner, classroom.id, problemId, outsider.id, draft)).rejects.toMatchObject({ status: 404 });
    await expect(service.problemDraft(owner, classroom.id, problemId, outsider.id)).rejects.toMatchObject({ status: 404 });
  });

  it('rejects problems outside the classroom', async () => {
    const repo = repository();
    repo.problemsBelongToClassroom = vi.fn(async () => false);
    const service = new ClassroomService(repo);
    await expect(service.problemDraft(student, classroom.id, problemId, student.id)).rejects.toMatchObject({ status: 404 });
    await expect(service.saveProblemDraft(student, classroom.id, problemId, student.id, draft)).rejects.toMatchObject({ status: 404 });
  });

  it('validates draft input at the HTTP boundary', async () => {
    const app = asUser(student, new ClassroomService(repository()));
    const base = `/api/v1/classrooms/${classroom.id}`;
    const tooLong = await supertest(app).put(`${base}/problems/${problemId}/drafts/${student.id}`)
      .send({ code: 'x'.repeat(PROBLEM_DRAFT_MAX_CODE_LENGTH + 1), yjsState: null });
    expect(tooLong.status).toBe(400);
    const ok = await supertest(app).put(`${base}/problems/${problemId}/drafts/${student.id}`).send(draft);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ problemId, userId: student.id, code: 'print(1)' });
    // Endpoint liệt kê bản nháp cho giáo viên đã bỏ.
    const teacherApp = asUser(owner, new ClassroomService(repository()));
    expect((await supertest(teacherApp).get(`${base}/problem-drafts?problemIds=${problemId}`)).status).toBe(404);
  });

  it('draft routes skip the shared 120/min IP limiter but are limited per user', async () => {
    const service = new ClassroomService(repository());
    const app = createApp({
      auth: (req, res, next) => { res.locals.user = { ...student, id: req.header('x-user') ?? student.id }; next(); },
      classrooms: service,
    });
    const url = `/api/v1/classrooms/${classroom.id}/problems/${problemId}/drafts/${student.id}`;
    const uid = (n: number) => `00000000-0000-4000-8000-${String(1000 + n).padStart(12, '0')}`;
    // 130 lần từ cùng một IP nhưng 130 user khác nhau: không user nào vượt hạn mức và IP không bị chặn.
    const statuses = await Promise.all(Array.from({ length: 130 }, (_, n) => supertest(app).put(url).set('x-user', uid(n)).send(draft).then((r) => r.status)));
    expect(statuses).not.toContain(429);
    // Cùng một user vượt hạn mức thì bị chặn; hạn mức tính theo user nên không dùng hết lượt của user khác.
    const heavy = await Promise.all(Array.from({ length: DRAFT_RATE_LIMIT_PER_MINUTE + 1 }, () => supertest(app).put(url).set('x-user', student.id).send(draft).then((r) => r.status)));
    expect(heavy.filter((status) => status === 429)).toHaveLength(1);
  });

  it('unauthenticated draft floods from one IP hit the looser per-IP draft limit', async () => {
    const app = createApp({
      auth: (_req, res) => { res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }); },
      classrooms: new ClassroomService(repository()),
    });
    const url = `/api/v1/classrooms/${classroom.id}/problems/${problemId}/drafts/${student.id}`;
    const statuses: number[] = [];
    for (let batch = 0; batch < DRAFT_IP_RATE_LIMIT_PER_MINUTE + 1; batch += 100) {
      const size = Math.min(100, DRAFT_IP_RATE_LIMIT_PER_MINUTE + 1 - batch);
      statuses.push(...await Promise.all(Array.from({ length: size }, () => supertest(app).get(url).then((r) => r.status))));
    }
    expect(statuses.filter((status) => status === 429)).toHaveLength(1);
    expect(statuses.filter((status) => status === 401)).toHaveLength(DRAFT_IP_RATE_LIMIT_PER_MINUTE);
  });
});
