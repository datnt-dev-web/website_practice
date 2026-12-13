import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { Sequelize } from 'sequelize';
import { Umzug, SequelizeStorage } from 'umzug';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createDatabase } from '../src/database/sequelize.js';
import { ProfileModel } from '../src/database/models/profile.model.js';
import { ClassroomModel } from '../src/database/models/classroom.model.js';
import { ClassMemberModel } from '../src/database/models/class-member.model.js';
import { AuditLogModel } from '../src/database/models/audit-log.model.js';
import { UserRoleModel } from '../src/database/models/user-role.model.js';
import { ProblemModel, ProblemRevisionModel } from '../src/database/models/problem.model.js';
import { ProblemClassroomModel } from '../src/database/models/problem-classroom.model.js';
import { ClassroomFileModel } from '../src/database/models/classroom-file.model.js';
import { ClassroomPracticeModel } from '../src/database/models/classroom-practice.model.js';
import { AlgorithmModel } from '../src/database/models/algorithm.model.js';
import { createApp } from '../src/app/app.js';
import { SequelizeClassroomRepository } from '../src/modules/classrooms/infrastructure/sequelize-classroom-repository.js';
import supertest from 'supertest';

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || !['localhost', '127.0.0.1'].includes(new URL(testUrl).hostname)) throw new Error('TEST_DATABASE_URL must point to local PostgreSQL');
const database = createDatabase(testUrl) as Sequelize;
const migrations = new Umzug({
  migrations: { glob: join(dirname(fileURLToPath(import.meta.url)), '../src/database/migrations/*.ts').replaceAll('\\', '/') },
  context: database.getQueryInterface(), storage: new SequelizeStorage({ sequelize: database }), logger: undefined,
});

describe('PostgreSQL migrations and CRUD', () => {
  beforeAll(async () => { await database.authenticate(); await migrations.up(); });
  afterAll(async () => { await database.close(); });
  it('runs protected CRUD through Express and PostgreSQL', async () => {
    const id = crypto.randomUUID();
    await ProfileModel.create({ id, email: 'integration@example.test' });
    const app = createApp({ database, auth: (_request, response, next) => {
      response.locals.user = { id, email: 'integration@example.test', role: 'member' };
      next();
    } });
    try {
      const created = await supertest(app).post('/api/v1/demo-items').send({ title: 'Integration item', status: 'active' });
      expect(created.status).toBe(201);
      const itemId = created.body.data.id as string;
      const listed = await supertest(app).get('/api/v1/demo-items?page=1&pageSize=10');
      expect(listed.status).toBe(200);
      expect(listed.body.data.some((item: { id: string }) => item.id === itemId)).toBe(true);
      const otherApp = createApp({ database, auth: (_request, response, next) => {
        response.locals.user = { id: crypto.randomUUID(), email: 'other@example.test', role: 'member' };
        next();
      } });
      expect((await supertest(otherApp).get(`/api/v1/demo-items/${itemId}`)).status).toBe(404);
      const updated = await supertest(app).patch(`/api/v1/demo-items/${itemId}`).send({ title: 'Updated item' });
      expect(updated.status).toBe(200);
      expect(updated.body.data.title).toBe('Updated item');
      const deleted = await supertest(app).delete(`/api/v1/demo-items/${itemId}`);
      expect(deleted.status).toBe(204);
      expect((await supertest(app).get(`/api/v1/demo-items/${itemId}`)).status).toBe(404);
    } finally {
      await ProfileModel.destroy({ where: { id } });
    }
  });
  it('enforces classroom ownership and membership in PostgreSQL', async () => {
    const teacherId = crypto.randomUUID();
    const studentId = crypto.randomUUID();
    const outsiderId = crypto.randomUUID();
    await ProfileModel.bulkCreate([
      { id: teacherId, email: 'teacher-class@example.test' },
      { id: studentId, email: 'student-class@example.test' },
      { id: outsiderId, email: 'outsider-class@example.test' },
    ]);
    const asUser = (id: string, teacher = false) => createApp({ database, auth: (_request, response, next) => {
      response.locals.user = { id, email: 'integration@example.test', role: 'member', roles: teacher ? ['student', 'teacher'] : ['student'] };
      next();
    } });
    const teacher = asUser(teacherId, true);
    const student = asUser(studentId);
    const outsider = asUser(outsiderId, true);
    let classroomId: string | undefined;
    try {
      const created = await supertest(teacher).post('/api/v1/classrooms').send({ name: 'Python 11A', classCode: '11A', schoolYear: '2026-2027', joinPolicy: 'approval' });
      expect(created.status).toBe(201);
      classroomId = created.body.data.id as string;
      const joinCode = created.body.data.joinCode as string;
      expect((await supertest(outsider).get(`/api/v1/classrooms/${classroomId}`)).status).toBe(404);
      const joined = await supertest(student).post('/api/v1/classrooms/join').send({ joinCode });
      expect(joined.status).toBe(200);
      expect(joined.body.data.status).toBe('pending');
      expect((await supertest(student).get(`/api/v1/classrooms/${classroomId}`)).status).toBe(200);
      expect((await supertest(student).get(`/api/v1/classrooms/${classroomId}/members`)).status).toBe(403);
      expect((await supertest(outsider).get(`/api/v1/classrooms/${classroomId}/members`)).status).toBe(404);
      const approved = await supertest(teacher).patch(`/api/v1/classrooms/${classroomId}/members/${studentId}`).send({ status: 'active' });
      expect(approved.status).toBe(200);
      const member = await ClassMemberModel.findOne({ where: { classroomId, userId: studentId } });
      expect(member?.status).toBe('active');
      const rotated = await supertest(teacher).post(`/api/v1/classrooms/${classroomId}/rotate-code`);
      expect(rotated.status).toBe(200);
      expect(rotated.body.data.joinCode).not.toBe(joinCode);
      expect((await supertest(outsider).post('/api/v1/classrooms/join').send({ joinCode })).status).toBe(404);
    } finally {
      if (classroomId) {
        await AuditLogModel.destroy({ where: { resourceType: 'classroom', resourceId: classroomId } });
        await ClassMemberModel.destroy({ where: { classroomId } });
        await ClassroomModel.destroy({ where: { id: classroomId } });
      }
      await ProfileModel.destroy({ where: { id: [teacherId, studentId, outsiderId] } });
    }
  });
  it('allows only admins to grant teacher role and records the change', async () => {
    const adminId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    await ProfileModel.bulkCreate([{ id: adminId, email: 'admin-role@example.test', role: 'admin' }, { id: userId, email: 'teacher-role@example.test' }]);
    const asUser = (id: string, role: 'member' | 'admin') => createApp({ database, auth: (_request, response, next) => {
      response.locals.user = { id, email: 'integration@example.test', role };
      next();
    } });
    try {
      expect((await supertest(asUser(userId, 'member')).put(`/api/v1/users/${userId}/teacher-role`).send({ enabled: true })).status).toBe(403);
      expect((await supertest(asUser(adminId, 'admin')).put(`/api/v1/users/${userId}/teacher-role`).send({ enabled: true })).status).toBe(200);
      expect(await UserRoleModel.count({ where: { userId, role: 'teacher' } })).toBe(1);
      expect(await AuditLogModel.count({ where: { actorId: adminId, resourceId: userId, action: 'user.teacher.grant' } })).toBe(1);
    } finally {
      await AuditLogModel.destroy({ where: { resourceType: 'profile', resourceId: userId } });
      await UserRoleModel.destroy({ where: { userId } });
      await ProfileModel.destroy({ where: { id: [adminId, userId] } });
    }
  });
  it('keeps published problem snapshots private and detects stale saves', async () => {
    const teacherId = crypto.randomUUID();
    const studentId = crypto.randomUUID();
    const outsiderId = crypto.randomUUID();
    await ProfileModel.bulkCreate([
      { id: teacherId, email: 'problem-teacher@example.test' },
      { id: studentId, email: 'problem-student@example.test' },
      { id: outsiderId, email: 'problem-outsider@example.test' },
    ]);
    const asUser = (id: string, teacher = false) => createApp({ database, auth: (_request, response, next) => {
      response.locals.user = { id, email: 'integration@example.test', role: 'member', roles: teacher ? ['student', 'teacher'] : ['student'] };
      next();
    } });
    const teacher = asUser(teacherId, true);
    const student = asUser(studentId);
    const outsider = asUser(outsiderId, true);
    let classroomId: string | undefined;
    let problemId: string | undefined;
    try {
      const classroom = await supertest(teacher).post('/api/v1/classrooms').send({ name: 'Problem test class', classCode: 'P11', schoolYear: '2026-2027', joinPolicy: 'open' });
      expect(classroom.status).toBe(201);
      classroomId = classroom.body.data.id as string;
      expect((await supertest(student).post('/api/v1/classrooms/join').send({ joinCode: classroom.body.data.joinCode })).status).toBe(200);
      const draft = {
        slug: `test-${crypto.randomUUID()}`, title: 'Bài kiểm thử riêng tư', contentMd: '# Bài kiểm thử',
        difficulty: 'easy', topic: 'Python', tags: ['test'], language: 'python', visibility: 'classroom', classroomId,
        judgeMode: 'stdin', starterCode: 'print(0)', referenceCode: 'print(2)',
        tests: [{ visibility: 'sample', input: '1', expected: '2', weight: 1 }, { visibility: 'hidden', input: 'private', expected: 'secret', weight: 1 }],
      };
      const created = await supertest(teacher).post('/api/v1/problems').send(draft);
      expect(created.status).toBe(201);
      problemId = created.body.data.id as string;
      expect((await supertest(student).get(`/api/v1/problems/${problemId}`)).status).toBe(404);
      expect((await supertest(outsider).put(`/api/v1/problems/${problemId}`).send({ expectedVersion: 1, draft })).status).toBe(404);
      expect((await supertest(teacher).post(`/api/v1/problems/${problemId}/publish`).send({ expectedVersion: 1 })).status).toBe(200);
      const visible = await supertest(student).get(`/api/v1/problems/${draft.slug}`);
      expect(visible.status).toBe(200);
      expect(visible.body.data.tests).toHaveLength(1);
      expect(JSON.stringify(visible.body.data)).not.toContain('secret');
      expect((await supertest(outsider).get(`/api/v1/problems/${draft.slug}`)).status).toBe(404);
      const saved = await supertest(teacher).put(`/api/v1/problems/${problemId}`).send({ expectedVersion: 1, draft: { ...draft, title: 'Bản sửa chưa công bố' } });
      expect(saved.status).toBe(200);
      expect((await supertest(teacher).put(`/api/v1/problems/${problemId}`).send({ expectedVersion: 1, draft })).status).toBe(409);
      const oldPublished = await supertest(student).get(`/api/v1/problems/${draft.slug}`);
      expect(oldPublished.body.data.title).toBe('Bài kiểm thử riêng tư');
    } finally {
      if (problemId) {
        await ProblemClassroomModel.destroy({ where: { problemId } });
        await ProblemRevisionModel.destroy({ where: { problemId } });
        await ProblemModel.destroy({ where: { id: problemId } });
      }
      if (classroomId) {
        await ClassroomPracticeModel.destroy({ where: { classroomId } });
        await ClassroomFileModel.destroy({ where: { classroomId } });
        await ClassMemberModel.destroy({ where: { classroomId } });
        await ClassroomModel.destroy({ where: { id: classroomId } });
      }
      await ProfileModel.destroy({ where: { id: [teacherId, studentId, outsiderId] } });
    }
  });
  it('upserts and lists classroom problem drafts', async () => {
    const teacherId = crypto.randomUUID();
    const studentId = crypto.randomUUID();
    const removedId = crypto.randomUUID();
    await ProfileModel.bulkCreate([
      { id: teacherId, email: 'draft-teacher@example.test' },
      { id: studentId, email: 'draft-student@example.test' },
      { id: removedId, email: 'draft-removed@example.test' },
    ]);
    const repository = new SequelizeClassroomRepository();
    let classroomId: string | undefined;
    let problemId: string | undefined;
    try {
      const classroom = await ClassroomModel.create({ ownerId: teacherId, name: 'Draft class', classCode: 'D11', schoolYear: '2026-2027', joinCodeHash: crypto.randomUUID().replaceAll('-', '') });
      classroomId = classroom.id;
      const problem = await ProblemModel.create({ ownerId: teacherId, slug: `draft-${crypto.randomUUID()}`, title: 'Bài nháp', difficulty: 'easy', topic: 'Python', tags: [], visibility: 'classroom', classroomId });
      problemId = problem.id;
      await ClassMemberModel.bulkCreate([
        { classroomId, userId: studentId, status: 'active' },
        { classroomId, userId: removedId, status: 'removed' },
      ]);
      await repository.upsertProblemDraft(classroomId, problemId, studentId, { code: 'print(1)', yjsState: 'AAE=' });
      await repository.upsertProblemDraft(classroomId, problemId, studentId, { code: 'print(2)', yjsState: 'AAE=' });
      await repository.upsertProblemDraft(classroomId, problemId, removedId, { code: 'print(3)', yjsState: null });
      const found = await repository.findProblemDraft(classroomId, problemId, studentId);
      expect(found?.code).toBe('print(2)');
      expect(found?.yjsState).toBe('AAE=');
      expect(await repository.findProblemDraft(classroomId, problemId, teacherId)).toBeNull();
      const listed = await repository.listProblemDrafts(classroomId, [problemId]);
      expect(listed).toHaveLength(1);
      expect(listed[0]?.email).toBe('draft-student@example.test');
      expect(listed[0]?.userId).toBe(studentId);
      expect(listed[0]?.yjsState).toBeNull();
      expect(await repository.listProblemDrafts(classroomId, [])).toEqual([]);
    } finally {
      if (classroomId) {
        await ProblemClassroomModel.destroy({ where: { classroomId } });
      }
      if (problemId) await ProblemModel.destroy({ where: { id: problemId } });
      if (classroomId) {
        await ClassMemberModel.destroy({ where: { classroomId } });
        await ClassroomModel.destroy({ where: { id: classroomId } });
      }
      await ProfileModel.destroy({ where: { id: [teacherId, studentId, removedId] } });
    }
  });
  it('stores algorithm simulations for admin CRUD and student search', async () => {
    const adminId = crypto.randomUUID();
    const studentId = crypto.randomUUID();
    await ProfileModel.bulkCreate([
      { id: adminId, email: 'algo-admin@example.test', role: 'admin' },
      { id: studentId, email: 'algo-student@example.test' },
    ]);
    const asUser = (id: string, role: 'member' | 'admin') => createApp({ database, auth: (_request, response, next) => {
      response.locals.user = { id, email: 'integration@example.test', role, roles: role === 'admin' ? ['student', 'admin'] : ['student'] };
      next();
    } });
    let algorithmId: string | undefined;
    try {
      const payload = {
        title: 'Quick Sort Trực Quan',
        topic: 'Sắp xếp',
        description: 'Minh họa chia để trị',
        fileName: 'quick-sort.html',
        htmlContent: '<h1>Quick Sort</h1>',
      };
      expect((await supertest(asUser(studentId, 'member')).post('/api/v1/algorithms').send(payload)).status).toBe(403);
      const created = await supertest(asUser(adminId, 'admin')).post('/api/v1/algorithms').send(payload);
      expect(created.status).toBe(201);
      algorithmId = created.body.data.id as string;
      const searched = await supertest(asUser(studentId, 'member')).get('/api/v1/algorithms?search=Quick');
      expect(searched.status).toBe(200);
      expect(searched.body.data.some((item: { id: string }) => item.id === algorithmId)).toBe(true);
      const updated = await supertest(asUser(adminId, 'admin')).put(`/api/v1/algorithms/${algorithmId}`).send({ ...payload, title: 'Quick Sort v2' });
      expect(updated.status).toBe(200);
      expect(updated.body.data.title).toBe('Quick Sort v2');
      expect((await supertest(asUser(adminId, 'admin')).delete(`/api/v1/algorithms/${algorithmId}`)).status).toBe(204);
      algorithmId = undefined;
    } finally {
      if (algorithmId) await AlgorithmModel.destroy({ where: { id: algorithmId } });
      await ProfileModel.destroy({ where: { id: [adminId, studentId] } });
    }
  });
});
