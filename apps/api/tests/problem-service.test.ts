import { describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import type { ProblemDraft } from '@starter/shared';
import { ProblemService } from '../src/modules/problems/application/problem-service.js';
import type { ProblemRecord, ProblemRepository } from '../src/modules/problems/domain/problem-repository.js';
import { problemRoutes } from '../src/modules/problems/presentation/routes.js';
import type { AuthUser } from '../src/infrastructure/auth/middleware.js';
import { sanitizeRunResult, type PythonRunner } from '../src/infrastructure/judge/python-runner.js';
import { createApp } from '../src/app/app.js';

const owner: AuthUser = { id: '00000000-0000-4000-8000-000000000001', email: 'teacher@example.test', role: 'member', roles: ['student', 'teacher'] };
const student: AuthUser = { id: '00000000-0000-4000-8000-000000000002', email: 'student@example.test', role: 'member', roles: ['student'] };
const outsider: AuthUser = { id: '00000000-0000-4000-8000-000000000003', email: 'other@example.test', role: 'member', roles: ['student', 'teacher'] };
const draft: ProblemDraft = {
  slug: 'bubble-sort', title: 'Bubble Sort', contentMd: '# Bubble Sort',
  difficulty: 'easy', topic: 'Sắp xếp', tags: ['python'], language: 'python',
  visibility: 'classroom', classroomId: '00000000-0000-4000-8000-000000000004',
  classroomIds: ['00000000-0000-4000-8000-000000000004'],
  judgeMode: 'stdin', codeRules: [], starterCode: 'print(1)', referenceCode: 'print(2)',
  teacherSolution: {
    format: 'pdf',
    fileName: 'loi-giai.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1024,
    storagePath: `${owner.id}/00000000-0000-4000-8000-000000000099-loi-giai.pdf`,
  },
  tests: [
    { visibility: 'sample', input: '1', expected: '2', weight: 1 },
    { visibility: 'hidden', input: 'secret', expected: 'secret-output', weight: 1 },
  ],
};
const record: ProblemRecord = {
  id: '00000000-0000-4000-8000-000000000005', ownerId: owner.id,
  slug: draft.slug, title: draft.title, difficulty: draft.difficulty, topic: draft.topic,
  tags: draft.tags, visibility: draft.visibility, classroomId: draft.classroomId,
  status: 'published', currentVersion: 1, publishedVersion: 1, updatedAt: new Date().toISOString(),
};

function repository(item = record): ProblemRepository {
  return {
    list: vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 12 })),
    topics: vi.fn(async () => ['Sắp xếp', 'Tìm kiếm']),
    find: vi.fn(async () => item), revision: vi.fn(async () => draft),
    assignedClassroomIds: vi.fn(async () => item.classroomId ? [item.classroomId] : []),
    assignedClassroomTopics: vi.fn(async () => ({})),
    canMemberAccess: vi.fn(async (_id, userId) => userId === student.id),
    ownsClassroom: vi.fn(async (_id, userId) => userId === owner.id),
    activeClassroom: vi.fn(async () => true),
    belongsToClassroom: vi.fn(async (_id, userId) => userId === student.id),
    create: vi.fn(async () => item), save: vi.fn(async () => item),
    publish: vi.fn(async () => item), archive: vi.fn(async () => item),
    createSubmission: vi.fn(async ({ problemId, result }) => ({
      id: '00000000-0000-4000-8000-000000000088',
      problemId,
      status: result.status,
      passedCount: result.passedCount,
      totalCount: result.totalCount,
      score: result.score,
      maxScore: result.maxScore,
      durationMs: result.durationMs,
      createdAt: new Date().toISOString(),
    })),
    listSubmissions: vi.fn(async () => []),
  };
}

describe('problem authorization and revision safety', () => {
  it('returns only sample tests to an active class member', async () => {
    const result = await new ProblemService(repository()).detail(student, record.slug);
    expect(result.tests).toEqual([draft.tests[0]]);
    expect(result).not.toHaveProperty('referenceCode');
    expect(result).not.toHaveProperty('teacherSolution');
    expect(JSON.stringify(result)).not.toContain('secret-output');
    expect(JSON.stringify(result)).not.toContain('loi-giai.pdf');

    const ownerResult = await new ProblemService(repository()).detail(owner, record.id);
    expect(ownerResult.teacherSolution).toEqual(draft.teacherSolution);
  });

  it('hides private and unassigned problems from students and other teachers', async () => {
    const repo = repository();
    repo.canMemberAccess = vi.fn(async () => false);
    const service = new ProblemService(repo);
    await expect(service.detail(student, record.slug)).rejects.toMatchObject({ status: 404 });
    await expect(service.detail(outsider, record.slug)).rejects.toMatchObject({ status: 404 });
    await expect(service.save(outsider, record.id, 1, draft)).rejects.toMatchObject({ status: 404 });
    await expect(new ProblemService(repository({ ...record, status: 'draft', publishedVersion: null })).detail(student, record.slug)).rejects.toMatchObject({ status: 404 });
  });

  it('rejects a stale revision and incomplete publish configuration', async () => {
    const storage = repository();
    storage.save = vi.fn(async () => 'conflict' as const);
    const service = new ProblemService(storage);
    await expect(service.save(owner, record.id, 1, draft)).rejects.toMatchObject({ status: 409 });
    storage.revision = vi.fn(async () => ({ ...draft, tests: draft.tests.filter((test) => test.visibility === 'sample') }));
    await expect(service.publish(owner, record.id, 1)).rejects.toMatchObject({ status: 400 });
    expect(storage.publish).not.toHaveBeenCalled();
  });

  it('rejects student authoring and invalid input at the HTTP boundary', async () => {
    const storage = repository();
    const app = createApp({ auth: (_request, response, next) => { response.locals.user = student; next(); }, problems: new ProblemService(storage) });
    expect((await supertest(app).post('/api/v1/problems').send(draft)).status).toBe(403);
    const ownerApp = createApp({ auth: (_request, response, next) => { response.locals.user = owner; next(); }, problems: new ProblemService(storage) });
    expect((await supertest(ownerApp).post('/api/v1/problems').send({ ...draft, visibility: 'classroom', classroomId: null, classroomIds: [] })).status).toBe(400);
    expect(storage.create).not.toHaveBeenCalled();
  });

  it('protects teacher solution files from students, outsiders, and cross-user paths', async () => {
    const storage = repository();
    const service = new ProblemService(storage);
    await expect(service.create(outsider, draft)).rejects.toMatchObject({ status: 403 });

    const express = (await import('express')).default;
    const downloadMock = vi.fn(async () => Buffer.from('%PDF-1.4\n'));
    const buildRouterApp = (user: AuthUser) => {
      const app = express();
      app.use((_request, response, next) => { response.locals.user = user; next(); });
      app.use('/api/v1/problems', problemRoutes(service, downloadMock));
      return app;
    };

    expect((await supertest(buildRouterApp(student)).get(`/api/v1/problems/${record.id}/solution-file`)).status).toBe(403);
    expect((await supertest(buildRouterApp(outsider)).get(`/api/v1/problems/${record.id}/solution-file`)).status).toBe(404);
    const ok = await supertest(buildRouterApp(owner)).get(`/api/v1/problems/${record.id}/solution-file`);
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toContain('application/pdf');
    expect(ok.headers['x-content-type-options']).toBe('nosniff');
    expect(downloadMock).toHaveBeenCalledWith(draft.teacherSolution?.format !== 'markdown' ? draft.teacherSolution?.storagePath : '');
  });

  it('runs freeform Run/Debug without grading and hides hidden test details when student submits', async () => {
    const storage = repository();
    const runner: PythonRunner = {
      evaluateProblem: vi.fn(async ({ tests, hideHiddenDetails }) =>
        sanitizeRunResult(
          {
            status: 'passed',
            passedCount: tests.length,
            totalCount: tests.length,
            score: tests.length,
            maxScore: tests.length,
            durationMs: 12,
            compileError: null,
            cases: tests.map((t, index) => ({
              index: index + 1,
              visibility: t.visibility,
              passed: true,
              input: t.input,
              expected: t.expected,
              actual: t.expected,
              stdout: '',
              error: null,
              durationMs: 4,
              weight: t.weight,
            })),
          },
          hideHiddenDetails,
        ),
      ),
      runFreeform: vi.fn(async () => ({ passed: true, stdout: 'Hello\n', error: null, durationMs: 5 })),
    };

    const service = new ProblemService(storage, runner);
    const runOut = await service.run(student, record.slug, 'print("Hello")', '');
    expect(runOut).toMatchObject({ executed: true, stdout: 'Hello\n', error: null });
    expect(runner.evaluateProblem).not.toHaveBeenCalled();
    expect(storage.createSubmission).not.toHaveBeenCalled();

    const submitOut = await service.submit(student, record.slug, 'print(2)');
    expect(submitOut.run.totalCount).toBe(2);
    expect(submitOut.run.cases[1]).toMatchObject({ visibility: 'hidden', passed: true });
    expect(submitOut.run.cases[1]).not.toHaveProperty('input');
    expect(submitOut.run.cases[1]).not.toHaveProperty('expected');
    expect(JSON.stringify(submitOut)).not.toContain('secret-output');
    expect(storage.createSubmission).toHaveBeenCalledTimes(1);

    const astHint = await service.hint(student, record.slug, { code: 'def f(a):\n    return sorted(a)', errorMessage: 'Vi phạm quy định: không được dùng sorted()' });
    expect(astHint.diagnosticType).toBe('ast_rule');
    const syntaxHint = await service.hint(student, record.slug, { code: 'if x > 1\n    print(x)', errorMessage: 'Lỗi cú pháp dòng 1: invalid syntax' });
    expect(syntaxHint.diagnosticType).toBe('syntax');
    const logicHint = await service.hint(student, record.slug, { code: 'def f(ds):\n    return ds[::-1]', actualOutput: '[3, 2, 1]', expectedOutput: '[1, 2, 3]' });
    expect(logicHint.diagnosticType).toBe('logic');
    expect(logicHint.hints.some((line) => line.includes('ngược'))).toBe(true);
    expect(JSON.stringify(astHint) + JSON.stringify(logicHint)).not.toContain(draft.referenceCode);
  });
});
