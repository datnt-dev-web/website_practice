import { Op, UniqueConstraintError } from 'sequelize';
import {
  ERROR_CODES,
  SOLUTION_MIME_TYPES,
  type ClassroomFileInput,
  type ClassroomFileItem,
  type ClassroomInput,
  type ClassroomLiveRunResult,
  type ClassroomLiveSession,
  type ClassroomLiveSessionStartInput,
  type ClassroomLiveSessionStateInput,
  type ClassroomPracticeGradeResult,
  type ClassroomPracticeInput,
  type ClassroomPracticeProblem,
  type ClassroomProblemDraft,
  type ClassroomProblemDraftSave,
  type ClassroomPracticeSubmissionSnapshot,
  type ClassroomResultsOverview,
  type ClassroomStudentPracticeSubmission,
  type ClassroomStudentProblemStatus,
  type ClassroomTopic,
  type ClassroomTopicFilterInput,
  type ClassroomTopicFilterState,
  type ClassroomTopicOverview,
  type ClassroomUpdate,
  type PracticeSubmissionReview,
  type ProblemDraft,
  type ProblemSolution,
} from '@starter/shared';
import { AppError } from '../../../common/errors/app-error.js';
import { ClassroomTopicFilterModel } from '../../../database/models/classroom-topic-filter.model.js';
import { ClassroomTopicModel } from '../../../database/models/classroom-topic.model.js';
import { ClassroomLiveSessionModel } from '../../../database/models/classroom-live-session.model.js';
import { ClassroomProblemDraftModel } from '../../../database/models/classroom-problem-draft.model.js';
import { ClassroomModel } from '../../../database/models/classroom.model.js';
import { ClassMemberModel } from '../../../database/models/class-member.model.js';
import { ProfileModel } from '../../../database/models/profile.model.js';
import { AuditLogModel } from '../../../database/models/audit-log.model.js';
import { ClassroomFileModel } from '../../../database/models/classroom-file.model.js';
import { ClassroomPracticeModel } from '../../../database/models/classroom-practice.model.js';
import { ProblemClassroomModel } from '../../../database/models/problem-classroom.model.js';
import { ProblemModel, ProblemRevisionModel } from '../../../database/models/problem.model.js';
import { PracticeSubmissionModel } from '../../../database/models/practice-submission.model.js';
import { ProblemSubmissionModel } from '../../../database/models/problem-submission.model.js';
import type { ClassroomPracticeRecord, ClassroomRecord, ClassroomRepository, MemberStatus } from '../domain/classroom-repository.js';

function toRecord(row: ClassroomModel): ClassroomRecord {
  return {
    id: row.id, ownerId: row.ownerId, name: row.name, classCode: row.classCode,
    schoolYear: row.schoolYear, description: row.description ?? null, joinPolicy: row.joinPolicy,
    status: row.status, joinCodeHash: row.joinCodeHash,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

function toFileItem(row: ClassroomFileModel): ClassroomFileItem {
  const file: ProblemSolution = row.format === 'markdown'
    ? { format: 'markdown', fileName: row.fileName, contentMd: row.contentMd ?? '' }
    : {
      format: row.format,
      fileName: row.fileName,
      mimeType: (row.mimeType as (typeof SOLUTION_MIME_TYPES)[keyof typeof SOLUTION_MIME_TYPES]) ?? SOLUTION_MIME_TYPES[row.format],
      sizeBytes: row.sizeBytes ?? 1,
      storagePath: row.storagePath ?? '',
    };
  return {
    id: row.id,
    classroomId: row.classroomId,
    ownerId: row.ownerId,
    title: row.title,
    file,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPracticeSet(row: ClassroomPracticeModel, problemMap: Map<string, ClassroomPracticeProblem>): ClassroomPracticeRecord {
  const problems = row.problemIds
    .map((id) => problemMap.get(id))
    .filter((item): item is ClassroomPracticeProblem => Boolean(item));
  return {
    id: row.id,
    classroomId: row.classroomId,
    ownerId: row.ownerId,
    title: row.title,
    description: row.description,
    durationMinutes: row.durationMinutes,
    status: row.status,
    dueAt: row.dueAt ? row.dueAt.toISOString() : null,
    maxAttempts: row.maxAttempts ?? null,
    problemIds: row.problemIds,
    questions: Array.isArray(row.questions) ? row.questions : [],
    problems,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSubmissionSnapshot(row: PracticeSubmissionModel, attemptCount: number): ClassroomPracticeSubmissionSnapshot {
  return {
    submissionId: row.id,
    submittedAt: row.createdAt.toISOString(),
    attemptCount,
    score: row.score,
    maxScore: row.maxScore,
    correctCount: row.correctCount,
    totalMcq: row.totalMcq,
    essayPassedCount: row.essayPassedCount,
    essayTotal: row.essayTotal,
    teacherScore: row.teacherScore ?? null,
    teacherFeedback: row.teacherFeedback ?? '',
    gradedAt: row.gradedAt ? row.gradedAt.toISOString() : null,
  };
}

function toSubmissionReview(row: PracticeSubmissionModel, attemptNumber: number): PracticeSubmissionReview {
  return {
    submissionId: row.id,
    practiceSetId: row.practiceSetId,
    submittedAt: row.createdAt.toISOString(),
    attemptNumber,
    score: row.score,
    maxScore: row.maxScore,
    correctCount: row.correctCount,
    totalMcq: row.totalMcq,
    essayPassedCount: row.essayPassedCount,
    essayTotal: row.essayTotal,
    teacherScore: row.teacherScore ?? null,
    teacherFeedback: row.teacherFeedback ?? '',
    gradedAt: row.gradedAt ? row.gradedAt.toISOString() : null,
    mcqAnswers: row.mcqAnswers ?? {},
    essayCodes: row.essayCodes ?? {},
    results: Array.isArray(row.result?.results) ? row.result.results : [],
    essayResults: Array.isArray(row.result?.essayResults) ? row.result.essayResults : [],
  };
}

async function loadProblemMap(problemIds: string[]): Promise<Map<string, ClassroomPracticeProblem>> {
  const uniqueIds = [...new Set(problemIds)];
  if (uniqueIds.length === 0) return new Map();
  const rows = await ProblemModel.findAll({
    where: { id: { [Op.in]: uniqueIds }, status: 'published' },
    attributes: ['id', 'slug', 'title', 'difficulty', 'topic'],
  });
  return new Map(rows.map((row) => [row.id, {
    id: row.id,
    slug: row.slug,
    title: row.title,
    difficulty: row.difficulty,
    topic: row.topic,
  }]));
}

/** Chuyển bản ghi bản nháp sang DTO; yjsState truyền riêng để danh sách có thể bỏ trống. */
function toProblemDraft(row: ClassroomProblemDraftModel, email: string, yjsState: string | null): ClassroomProblemDraft {
  return {
    classroomId: row.classroomId,
    problemId: row.problemId,
    userId: row.userId,
    email,
    code: row.code,
    yjsState,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class SequelizeClassroomRepository implements ClassroomRepository {
  async list(userId: string) {
    const memberships = await ClassMemberModel.findAll({ where: { userId, status: { [Op.in]: ['pending', 'active'] } }, attributes: ['classroomId'] });
    const rows = await ClassroomModel.findAll({ where: { [Op.or]: [{ ownerId: userId }, { id: { [Op.in]: memberships.map((member) => member.classroomId) } }] }, order: [['createdAt', 'DESC']] });
    return rows.map(toRecord);
  }

  async find(id: string) {
    const row = await ClassroomModel.findByPk(id);
    return row ? toRecord(row) : null;
  }

  async findByCodeHash(joinCodeHash: string) {
    const row = await ClassroomModel.findOne({ where: { joinCodeHash } });
    return row ? toRecord(row) : null;
  }

  async create(ownerId: string, input: ClassroomInput, joinCodeHash: string) {
    const row = await ClassroomModel.create({ ownerId, ...input, joinCodeHash });
    return toRecord(row);
  }

  async update(id: string, input: ClassroomUpdate) {
    const row = await ClassroomModel.findByPk(id);
    if (!row) throw new Error('Classroom disappeared during update');
    await row.update({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.classCode !== undefined ? { classCode: input.classCode } : {}),
      ...(input.schoolYear !== undefined ? { schoolYear: input.schoolYear } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.joinPolicy !== undefined ? { joinPolicy: input.joinPolicy } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    });
    return toRecord(row);
  }

  async rotateCode(id: string, joinCodeHash: string) {
    await ClassroomModel.update({ joinCodeHash }, { where: { id } });
  }

  async memberStatus(classroomId: string, userId: string): Promise<MemberStatus | null> {
    const row = await ClassMemberModel.findOne({ where: { classroomId, userId } });
    return row?.status ?? null;
  }

  async join(classroomId: string, userId: string, status: 'pending' | 'active', codeHash: string): Promise<MemberStatus | null> {
    return ClassroomModel.sequelize!.transaction(async (transaction) => {
      const classroom = await ClassroomModel.findByPk(classroomId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!classroom || classroom.joinCodeHash !== codeHash || classroom.status !== 'active') return null;
      const [row] = await ClassMemberModel.findOrCreate({
        where: { classroomId, userId }, defaults: { classroomId, userId, status, joinedAt: status === 'active' ? new Date() : null }, transaction,
      });
      return row.status;
    });
  }

  async members(classroomId: string) {
    const rows = await ClassMemberModel.findAll({ where: { classroomId }, order: [['createdAt', 'ASC']] });
    const profiles = await ProfileModel.findAll({ where: { id: { [Op.in]: rows.map((row) => row.userId) } } });
    const email = new Map(profiles.map((profile) => [profile.id, profile.email]));
    return rows.map((row) => ({ userId: row.userId, email: email.get(row.userId) ?? '', status: row.status, joinedAt: row.joinedAt?.toISOString() ?? null, removedReason: row.removedReason ?? null }));
  }

  async changeMember(actorId: string, classroomId: string, userId: string, status: 'active' | 'rejected' | 'removed', reason: string | null) {
    return ClassroomModel.sequelize!.transaction(async (transaction) => {
      const row = await ClassMemberModel.findOne({ where: { classroomId, userId }, transaction, lock: transaction.LOCK.UPDATE });
      if (!row) return 'missing' as const;
      const before = row.status;
      if (before === status) return 'unchanged' as const;
      if ((status === 'removed' && before !== 'active') || (status !== 'removed' && before !== 'pending')) return 'invalid' as const;
      await row.update({ status, removedReason: status === 'removed' ? reason : null, joinedAt: status === 'active' ? row.joinedAt ?? new Date() : row.joinedAt }, { transaction });
      await AuditLogModel.create({ actorId, action: `classroom.member.${status}`, resourceType: 'classroom', resourceId: classroomId, beforeJson: { userId, status: before }, afterJson: { userId, status, reason } }, { transaction });
      return 'updated' as const;
    });
  }

  async listFiles(classroomId: string): Promise<ClassroomFileItem[]> {
    const rows = await ClassroomFileModel.findAll({ where: { classroomId }, order: [['updatedAt', 'DESC']] });
    return rows.map(toFileItem);
  }

  async findFile(classroomId: string, fileId: string): Promise<ClassroomFileItem | null> {
    const row = await ClassroomFileModel.findOne({ where: { id: fileId, classroomId } });
    return row ? toFileItem(row) : null;
  }

  async createFile(classroomId: string, ownerId: string, input: ClassroomFileInput): Promise<ClassroomFileItem> {
    const row = await ClassroomFileModel.create({
      classroomId,
      ownerId,
      title: input.title,
      format: input.file.format,
      fileName: input.file.fileName,
      mimeType: input.file.format === 'markdown' ? null : input.file.mimeType,
      sizeBytes: input.file.format === 'markdown' ? null : input.file.sizeBytes,
      contentMd: input.file.format === 'markdown' ? input.file.contentMd : null,
      storagePath: input.file.format === 'markdown' ? null : input.file.storagePath,
    });
    return toFileItem(row);
  }

  async deleteFile(classroomId: string, fileId: string): Promise<boolean> {
    return (await ClassroomFileModel.destroy({ where: { id: fileId, classroomId } })) > 0;
  }

  async listPracticeSets(classroomId: string): Promise<ClassroomPracticeRecord[]> {
    const rows = await ClassroomPracticeModel.findAll({ where: { classroomId }, order: [['updatedAt', 'DESC']] });
    const allIds = rows.flatMap((row) => row.problemIds);
    const problemMap = await loadProblemMap(allIds);
    return rows.map((row) => toPracticeSet(row, problemMap));
  }

  async findPracticeSet(classroomId: string, setId: string): Promise<ClassroomPracticeRecord | null> {
    const row = await ClassroomPracticeModel.findOne({ where: { id: setId, classroomId } });
    if (!row) return null;
    const problemMap = await loadProblemMap(row.problemIds);
    return toPracticeSet(row, problemMap);
  }

  async problemsBelongToClassroom(classroomId: string, problemIds: string[]): Promise<boolean> {
    const uniqueIds = [...new Set(problemIds)];
    if (uniqueIds.length === 0) return true;
    const assignments = await ProblemClassroomModel.findAll({
      where: { classroomId, problemId: { [Op.in]: uniqueIds } },
      attributes: ['problemId'],
    });
    if (assignments.length !== uniqueIds.length) return false;
    const publishedCount = await ProblemModel.count({
      where: { id: { [Op.in]: uniqueIds }, status: 'published' },
    });
    return publishedCount === uniqueIds.length;
  }

  async createPracticeSet(classroomId: string, ownerId: string, input: ClassroomPracticeInput): Promise<ClassroomPracticeRecord> {
    const uniqueIds = [...new Set(input.problemIds)];
    const row = await ClassroomPracticeModel.create({
      classroomId,
      ownerId,
      title: input.title,
      description: input.description,
      durationMinutes: input.durationMinutes,
      status: input.status,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      maxAttempts: input.maxAttempts ?? null,
      problemIds: uniqueIds,
      questions: input.questions,
    });
    const problemMap = await loadProblemMap(uniqueIds);
    return toPracticeSet(row, problemMap);
  }

  async updatePracticeSet(classroomId: string, setId: string, input: ClassroomPracticeInput): Promise<ClassroomPracticeRecord | null> {
    const row = await ClassroomPracticeModel.findOne({ where: { id: setId, classroomId } });
    if (!row) return null;
    const uniqueIds = [...new Set(input.problemIds)];
    await row.update({
      title: input.title,
      description: input.description,
      durationMinutes: input.durationMinutes,
      status: input.status,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      maxAttempts: input.maxAttempts ?? null,
      problemIds: uniqueIds,
      questions: input.questions,
    });
    const problemMap = await loadProblemMap(uniqueIds);
    return toPracticeSet(row, problemMap);
  }

  async deletePracticeSet(classroomId: string, setId: string): Promise<boolean> {
    return (await ClassroomPracticeModel.destroy({ where: { id: setId, classroomId } })) > 0;
  }

  async findPublishedProblemDraft(problemId: string): Promise<ProblemDraft | null> {
    const row = await ProblemModel.findByPk(problemId);
    if (!row) return null;
    const version = row.publishedVersion ?? row.currentVersion;
    const revision = await ProblemRevisionModel.findOne({ where: { problemId: row.id, version } });
    return revision?.snapshot ?? null;
  }

  async listPracticeSubmissions(classroomId: string, userId: string): Promise<Map<string, ClassroomPracticeSubmissionSnapshot>> {
    const rows = await PracticeSubmissionModel.findAll({
      where: { classroomId, userId },
      order: [['createdAt', 'DESC']],
    });
    const counts = new Map<string, number>();
    const latest = new Map<string, PracticeSubmissionModel>();
    for (const row of rows) {
      counts.set(row.practiceSetId, (counts.get(row.practiceSetId) ?? 0) + 1);
      if (!latest.has(row.practiceSetId)) latest.set(row.practiceSetId, row);
    }
    const map = new Map<string, ClassroomPracticeSubmissionSnapshot>();
    for (const [setId, row] of latest.entries()) {
      map.set(setId, toSubmissionSnapshot(row, counts.get(setId) ?? 1));
    }
    return map;
  }

  async countPracticeSubmissionsForUser(practiceSetId: string, userId: string): Promise<number> {
    return PracticeSubmissionModel.count({ where: { practiceSetId, userId } });
  }

  async findPracticeSubmissionForUser(practiceSetId: string, userId: string): Promise<PracticeSubmissionReview | null> {
    const rows = await PracticeSubmissionModel.findAll({
      where: { practiceSetId, userId },
      order: [['createdAt', 'DESC']],
    });
    const latest = rows[0];
    if (!latest) return null;
    return toSubmissionReview(latest, rows.length);
  }

  async listPracticeSetStudentSubmissions(classroomId: string, setId: string): Promise<ClassroomStudentPracticeSubmission[]> {
    const rows = await PracticeSubmissionModel.findAll({
      where: { classroomId, practiceSetId: setId },
      order: [['createdAt', 'DESC']],
    });
    const counts = new Map<string, number>();
    const latestByUser = new Map<string, PracticeSubmissionModel>();
    for (const row of rows) {
      counts.set(row.userId, (counts.get(row.userId) ?? 0) + 1);
      if (!latestByUser.has(row.userId)) latestByUser.set(row.userId, row);
    }
    const userIds = [...latestByUser.keys()];
    const profiles = userIds.length > 0
      ? await ProfileModel.findAll({ where: { id: { [Op.in]: userIds } }, attributes: ['id', 'email'] })
      : [];
    const emailMap = new Map(profiles.map((p) => [p.id, p.email]));
    return [...latestByUser.values()].map((row) => ({
      ...toSubmissionReview(row, counts.get(row.userId) ?? 1),
      userId: row.userId,
      email: emailMap.get(row.userId) ?? '',
    }));
  }

  async gradePracticeSubmission(
    classroomId: string,
    setId: string,
    submissionId: string,
    actorId: string,
    teacherScore: number | null,
    teacherFeedback: string,
  ): Promise<ClassroomStudentPracticeSubmission | null> {
    const row = await PracticeSubmissionModel.findOne({
      where: { id: submissionId, classroomId, practiceSetId: setId },
    });
    if (!row) return null;
    await row.update({
      teacherScore,
      teacherFeedback,
      gradedAt: new Date(),
      gradedBy: actorId,
    });
    const profile = await ProfileModel.findByPk(row.userId, { attributes: ['id', 'email'] });
    const totalAttempts = await PracticeSubmissionModel.count({
      where: { practiceSetId: setId, userId: row.userId },
    });
    return {
      ...toSubmissionReview(row, totalAttempts),
      userId: row.userId,
      email: profile?.email ?? '',
    };
  }

  async getResultsOverview(classroomId: string): Promise<ClassroomResultsOverview> {
    const [members, problemAssignments, practiceSetRows] = await Promise.all([
      ClassMemberModel.findAll({
        where: { classroomId, status: 'active' },
        order: [['createdAt', 'ASC']],
      }),
      ProblemClassroomModel.findAll({
        where: { classroomId },
        attributes: ['problemId'],
      }),
      ClassroomPracticeModel.findAll({
        where: { classroomId },
        order: [['updatedAt', 'DESC']],
      }),
    ]);

    const userIds = members.map((m) => m.userId);
    const assignedProblemIds = [...new Set(problemAssignments.map((p) => p.problemId))];
    const practiceSetIds = practiceSetRows.map((p) => p.id);

    const [profiles, problemRows, problemSubs, practiceSubs] = await Promise.all([
      userIds.length > 0
        ? ProfileModel.findAll({ where: { id: { [Op.in]: userIds } }, attributes: ['id', 'email'] })
        : Promise.resolve([]),
      assignedProblemIds.length > 0
        ? ProblemModel.findAll({
            where: { id: { [Op.in]: assignedProblemIds }, status: 'published' },
            attributes: ['id', 'slug', 'title', 'difficulty', 'topic'],
            order: [['updatedAt', 'DESC']],
          })
        : Promise.resolve([]),
      userIds.length > 0 && assignedProblemIds.length > 0
        ? ProblemSubmissionModel.findAll({
            where: { userId: { [Op.in]: userIds }, problemId: { [Op.in]: assignedProblemIds } },
            order: [['createdAt', 'DESC']],
          })
        : Promise.resolve([]),
      userIds.length > 0 && practiceSetIds.length > 0
        ? PracticeSubmissionModel.findAll({
            where: { classroomId, userId: { [Op.in]: userIds }, practiceSetId: { [Op.in]: practiceSetIds } },
            order: [['createdAt', 'DESC']],
          })
        : Promise.resolve([]),
    ]);

    const emailMap = new Map(profiles.map((p) => [p.id, p.email]));
    const problems: ClassroomPracticeProblem[] = problemRows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      difficulty: row.difficulty,
      topic: row.topic,
    }));

    const practiceSets = practiceSetRows.map((row) => ({
      id: row.id,
      title: row.title,
      durationMinutes: row.durationMinutes,
      status: row.status,
      dueAt: row.dueAt ? row.dueAt.toISOString() : null,
      questionCount: Array.isArray(row.questions) && row.questions.length > 0 ? row.questions.length : row.problemIds.length,
    }));

    const problemStatusByUser = new Map<string, Record<string, ClassroomStudentProblemStatus>>();
    for (const sub of problemSubs) {
      const userRecord = problemStatusByUser.get(sub.userId) ?? {};
      const existing = userRecord[sub.problemId];
      if (!existing) {
        userRecord[sub.problemId] = {
          problemId: sub.problemId,
          status: sub.status === 'passed' ? 'passed' : 'attempted',
          passedCount: sub.passedCount,
          totalCount: sub.totalCount,
          score: sub.score,
          maxScore: sub.maxScore,
          submittedAt: sub.createdAt.toISOString(),
          latestCode: sub.code,
        };
      } else if (sub.status === 'passed' && existing.status !== 'passed') {
        userRecord[sub.problemId] = {
          ...existing,
          status: 'passed',
          passedCount: sub.passedCount,
          totalCount: sub.totalCount,
          score: sub.score,
          maxScore: sub.maxScore,
        };
      }
      problemStatusByUser.set(sub.userId, userRecord);
    }

    const practiceCounts = new Map<string, number>();
    const practiceLatest = new Map<string, PracticeSubmissionModel>();
    for (const sub of practiceSubs) {
      const key = `${sub.userId}:${sub.practiceSetId}`;
      practiceCounts.set(key, (practiceCounts.get(key) ?? 0) + 1);
      if (!practiceLatest.has(key)) practiceLatest.set(key, sub);
    }

    const students = members.map((member) => {
      const pStatuses = problemStatusByUser.get(member.userId) ?? {};
      let passed = 0;
      let attempted = 0;
      for (const p of problems) {
        const st = pStatuses[p.id];
        if (!st) continue;
        attempted += 1;
        if (st.status === 'passed') passed += 1;
      }

      const prStatuses: Record<string, ClassroomPracticeSubmissionSnapshot> = {};
      let submittedSets = 0;
      for (const ps of practiceSets) {
        const key = `${member.userId}:${ps.id}`;
        const row = practiceLatest.get(key);
        if (row) {
          submittedSets += 1;
          prStatuses[ps.id] = toSubmissionSnapshot(row, practiceCounts.get(key) ?? 1);
        }
      }

      return {
        userId: member.userId,
        email: emailMap.get(member.userId) ?? '',
        joinedAt: member.joinedAt ? member.joinedAt.toISOString() : null,
        problemStats: { passed, attempted, total: problems.length },
        practiceStats: { submitted: submittedSets, total: practiceSets.length },
        problemStatuses: pStatuses,
        practiceStatuses: prStatuses,
      };
    });

    return { students, problems, practiceSets };
  }

  async savePracticeSubmission({
    practiceSetId,
    classroomId,
    userId,
    mcqAnswers,
    essayCodes,
    result,
  }: {
    practiceSetId: string;
    classroomId: string;
    userId: string;
    mcqAnswers: Record<string, number>;
    essayCodes: Record<string, string>;
    result: ClassroomPracticeGradeResult;
  }): Promise<void> {
    await PracticeSubmissionModel.create({
      practiceSetId,
      classroomId,
      userId,
      mcqAnswers,
      essayCodes,
      score: result.score,
      maxScore: result.maxScore,
      correctCount: result.correctCount,
      totalMcq: result.totalMcq,
      essayPassedCount: result.essayPassedCount,
      essayTotal: result.essayTotal,
      status: 'submitted',
      result,
    });
  }

  async getTopicOverview(classroomId: string, includeUnpublished: boolean): Promise<ClassroomTopicOverview> {
    const [topics, assignments] = await Promise.all([
      ClassroomTopicModel.findAll({
        where: { classroomId },
        order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']],
      }),
      ProblemClassroomModel.findAll({
        where: { classroomId },
        attributes: ['problemId', 'topicId'],
      }),
    ]);

    let visibleAssignments = assignments;
    if (assignments.length > 0) {
      const problemRows = await ProblemModel.findAll({
        where: {
          id: { [Op.in]: assignments.map((item) => item.problemId) },
          status: includeUnpublished ? { [Op.ne]: 'archived' } : 'published',
        },
        attributes: ['id'],
      });
      const allowedIds = new Set(problemRows.map((row) => row.id));
      visibleAssignments = assignments.filter((item) => allowedIds.has(item.problemId));
    }

    const counts = new Map<string, number>();
    let unassignedCount = 0;
    for (const row of visibleAssignments) {
      if (row.topicId) {
        counts.set(row.topicId, (counts.get(row.topicId) ?? 0) + 1);
      } else {
        unassignedCount += 1;
      }
    }

    return {
      topics: topics.map((topic) => ({
        id: topic.id,
        classroomId: topic.classroomId,
        name: topic.name,
        sortOrder: topic.sortOrder,
        problemCount: counts.get(topic.id) ?? 0,
        createdAt: topic.createdAt.toISOString(),
        updatedAt: topic.updatedAt.toISOString(),
      })),
      unassignedCount,
      totalProblems: visibleAssignments.length,
    };
  }

  async createTopic(classroomId: string, actorId: string, name: string): Promise<ClassroomTopic> {
    const maxSort = (await ClassroomTopicModel.max('sortOrder', { where: { classroomId } })) as number | null;
    try {
      const row = await ClassroomTopicModel.create({
        classroomId,
        name,
        sortOrder: (typeof maxSort === 'number' ? maxSort : -1) + 1,
        createdBy: actorId,
      });
      return {
        id: row.id,
        classroomId: row.classroomId,
        name: row.name,
        sortOrder: row.sortOrder,
        problemCount: 0,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Topic already exists in this classroom');
      }
      throw error;
    }
  }

  async renameTopic(classroomId: string, topicId: string, name: string): Promise<ClassroomTopic | null> {
    const row = await ClassroomTopicModel.findOne({ where: { id: topicId, classroomId } });
    if (!row) return null;
    try {
      await row.update({ name });
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Topic already exists in this classroom');
      }
      throw error;
    }
    const problemCount = await ProblemClassroomModel.count({ where: { classroomId, topicId } });
    return {
      id: row.id,
      classroomId: row.classroomId,
      name: row.name,
      sortOrder: row.sortOrder,
      problemCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async deleteTopic(classroomId: string, topicId: string): Promise<boolean> {
    const deleted = await ClassroomTopicModel.destroy({ where: { id: topicId, classroomId } });
    return deleted > 0;
  }

  async assignProblemToTopic(
    classroomId: string,
    problemId: string,
    topicId: string | null,
    actorId: string,
    isAdmin: boolean,
  ): Promise<void> {
    await ClassroomModel.sequelize!.transaction(async (transaction) => {
      if (topicId !== null) {
        const topic = await ClassroomTopicModel.findOne({
          where: { id: topicId, classroomId },
          transaction,
        });
        if (!topic) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Topic not found');
      }
      const problem = await ProblemModel.findByPk(problemId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!problem || (!isAdmin && problem.ownerId !== actorId)) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Problem not found');
      }

      const existing = await ProblemClassroomModel.findOne({
        where: { classroomId, problemId },
        transaction,
      });
      if (existing) {
        await existing.update({ topicId }, { transaction });
      } else {
        await ProblemClassroomModel.create({ classroomId, problemId, topicId }, { transaction });
      }

      const allLinks = await ProblemClassroomModel.findAll({
        where: { problemId },
        attributes: ['classroomId'],
        transaction,
      });
      const classroomIds = allLinks.map((item) => item.classroomId);
      await problem.update(
        {
          visibility: 'classroom',
          classroomId: problem.classroomId ?? classroomId,
        },
        { transaction },
      );

      // Giữ bản nháp hiện tại đồng bộ với danh sách lớp đã gán khi giáo viên mở studio chỉnh sửa.
      const latestRevision = await ProblemRevisionModel.findOne({
        where: { problemId, version: problem.currentVersion },
        transaction,
      });
      if (latestRevision) {
        await latestRevision.update(
          {
            snapshot: {
              ...latestRevision.snapshot,
              visibility: 'classroom',
              classroomId: classroomIds[0] ?? classroomId,
              classroomIds,
            },
          },
          { transaction },
        );
      }
    });
  }

  async removeProblemFromClassroom(
    classroomId: string,
    problemId: string,
    actorId: string,
    isAdmin: boolean,
  ): Promise<boolean> {
    return ClassroomModel.sequelize!.transaction(async (transaction) => {
      const problem = await ProblemModel.findByPk(problemId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!problem || (!isAdmin && problem.ownerId !== actorId)) {
        return false;
      }
      const deleted = await ProblemClassroomModel.destroy({
        where: { classroomId, problemId },
        transaction,
      });
      if (deleted === 0) return false;

      const remaining = await ProblemClassroomModel.findAll({
        where: { problemId },
        attributes: ['classroomId'],
        transaction,
      });
      const classroomIds = remaining.map((item) => item.classroomId);
      const nextVisibility = classroomIds.length > 0 ? 'classroom' : 'unlisted';
      const nextClassroomId = classroomIds[0] ?? null;

      await problem.update(
        { visibility: nextVisibility, classroomId: nextClassroomId },
        { transaction },
      );
      const latestRevision = await ProblemRevisionModel.findOne({
        where: { problemId, version: problem.currentVersion },
        transaction,
      });
      if (latestRevision) {
        await latestRevision.update(
          {
            snapshot: {
              ...latestRevision.snapshot,
              visibility: nextVisibility,
              classroomId: nextClassroomId,
              classroomIds,
            },
          },
          { transaction },
        );
      }
      return true;
    });
  }

  async getTopicFilter(classroomId: string, userId: string): Promise<ClassroomTopicFilterState> {
    const row = await ClassroomTopicFilterModel.findOne({ where: { classroomId, userId } });
    if (!row) return { mode: 'all', topicId: null, searchText: '' };
    if (row.mode === 'topic' && !row.selectedTopicId) {
      return { mode: 'all', topicId: null, searchText: row.searchText };
    }
    return {
      mode: row.mode,
      topicId: row.selectedTopicId ?? null,
      searchText: row.searchText,
    };
  }

  async saveTopicFilter(
    classroomId: string,
    userId: string,
    input: ClassroomTopicFilterInput,
  ): Promise<ClassroomTopicFilterState> {
    if (input.mode === 'topic') {
      const topic = await ClassroomTopicModel.findOne({
        where: { id: input.topicId!, classroomId },
        attributes: ['id'],
      });
      if (!topic) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Topic not found');
    }

    const selectedTopicId = input.mode === 'topic' ? input.topicId : null;
    await ClassroomModel.sequelize!.transaction(async (transaction) => {
      const existing = await ClassroomTopicFilterModel.findOne({
        where: { classroomId, userId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (existing) {
        await existing.update(
          { mode: input.mode, selectedTopicId, searchText: input.searchText },
          { transaction },
        );
        return;
      }
      await ClassroomTopicFilterModel.create(
        {
          classroomId,
          userId,
          mode: input.mode,
          selectedTopicId,
          searchText: input.searchText,
        },
        { transaction },
      );
    });
    return {
      mode: input.mode,
      topicId: selectedTopicId,
      searchText: input.searchText,
    };
  }

  private toLiveSession(classroomId: string, row?: ClassroomLiveSessionModel | null): ClassroomLiveSession {
    if (!row) {
      return {
        classroomId,
        status: 'ended',
        title: 'Phiên code trực tiếp',
        problemId: null,
        code: '# Viết mã nguồn Python tại đây\n',
        yjsState: null,
        editorUserIds: [],
        lastRunOutput: null,
        startedBy: null,
        updatedAt: new Date(0).toISOString(),
      };
    }
    return {
      classroomId: row.classroomId,
      status: row.status,
      title: row.title,
      problemId: row.problemId ?? null,
      code: row.code,
      yjsState: row.yjsState ?? null,
      editorUserIds: Array.isArray(row.editorUserIds) ? row.editorUserIds : [],
      lastRunOutput: row.lastRunOutput ?? null,
      startedBy: row.startedBy ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getLiveSession(classroomId: string): Promise<ClassroomLiveSession> {
    const row = await ClassroomLiveSessionModel.findByPk(classroomId);
    return this.toLiveSession(classroomId, row);
  }

  async startLiveSession(
    classroomId: string,
    actorId: string,
    input: ClassroomLiveSessionStartInput,
    initialCode?: string,
  ): Promise<ClassroomLiveSession> {
    const row = await ClassroomModel.sequelize!.transaction(async (transaction) => {
      const existing = await ClassroomLiveSessionModel.findByPk(classroomId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (existing) {
        const shouldReset = input.resetCode || initialCode !== undefined;
        await existing.update(
          {
            status: 'active',
            title: input.title,
            problemId: input.problemId,
            startedBy: actorId,
            ...(shouldReset ? { code: initialCode ?? '', yjsState: null } : {}),
          },
          { transaction },
        );
        return existing;
      }
      return ClassroomLiveSessionModel.create(
        {
          classroomId,
          status: 'active',
          title: input.title,
          problemId: input.problemId,
          code: initialCode ?? '# Viết mã nguồn Python tại đây\n',
          yjsState: null,
          editorUserIds: [],
          lastRunOutput: null,
          startedBy: actorId,
        },
        { transaction },
      );
    });
    return this.toLiveSession(classroomId, row);
  }

  async endLiveSession(classroomId: string): Promise<ClassroomLiveSession> {
    const row = await ClassroomModel.sequelize!.transaction(async (transaction) => {
      const existing = await ClassroomLiveSessionModel.findByPk(classroomId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!existing) return null;
      await existing.update({ status: 'ended', editorUserIds: [] }, { transaction });
      return existing;
    });
    return this.toLiveSession(classroomId, row);
  }

  async updateLiveSessionPermissions(
    classroomId: string,
    editorUserIds: string[],
  ): Promise<ClassroomLiveSession> {
    const row = await ClassroomModel.sequelize!.transaction(async (transaction) => {
      const existing = await ClassroomLiveSessionModel.findByPk(classroomId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!existing) {
        return ClassroomLiveSessionModel.create(
          {
            classroomId,
            status: 'ended',
            editorUserIds,
          },
          { transaction },
        );
      }
      await existing.update({ editorUserIds }, { transaction });
      return existing;
    });
    return this.toLiveSession(classroomId, row);
  }

  async saveLiveSessionState(
    classroomId: string,
    input: ClassroomLiveSessionStateInput,
  ): Promise<ClassroomLiveSession> {
    const row = await ClassroomModel.sequelize!.transaction(async (transaction) => {
      const existing = await ClassroomLiveSessionModel.findByPk(classroomId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!existing) {
        return ClassroomLiveSessionModel.create(
          {
            classroomId,
            status: 'active',
            code: input.code,
            yjsState: input.yjsState ?? null,
          },
          { transaction },
        );
      }
      await existing.update(
        {
          code: input.code,
          ...(input.yjsState !== undefined ? { yjsState: input.yjsState } : {}),
        },
        { transaction },
      );
      return existing;
    });
    return this.toLiveSession(classroomId, row);
  }

  async saveLiveSessionRunResult(
    classroomId: string,
    result: ClassroomLiveRunResult,
  ): Promise<ClassroomLiveSession> {
    const row = await ClassroomModel.sequelize!.transaction(async (transaction) => {
      const existing = await ClassroomLiveSessionModel.findByPk(classroomId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!existing) {
        return ClassroomLiveSessionModel.create(
          {
            classroomId,
            status: 'active',
            lastRunOutput: result,
          },
          { transaction },
        );
      }
      await existing.update({ lastRunOutput: result }, { transaction });
      return existing;
    });
    return this.toLiveSession(classroomId, row);
  }

  async findProblemDraft(classroomId: string, problemId: string, userId: string): Promise<ClassroomProblemDraft | null> {
    const row = await ClassroomProblemDraftModel.findOne({ where: { classroomId, problemId, userId } });
    if (!row) return null;
    const profile = await ProfileModel.findByPk(userId, { attributes: ['id', 'email'] });
    return toProblemDraft(row, profile?.email ?? '', row.yjsState);
  }

  async upsertProblemDraft(
    classroomId: string,
    problemId: string,
    userId: string,
    input: ClassroomProblemDraftSave,
  ): Promise<ClassroomProblemDraft> {
    await ClassroomProblemDraftModel.upsert({ classroomId, problemId, userId, code: input.code, yjsState: input.yjsState });
    const draft = await this.findProblemDraft(classroomId, problemId, userId);
    return draft!;
  }

  async listProblemDrafts(classroomId: string, problemIds: string[]): Promise<ClassroomProblemDraft[]> {
    if (problemIds.length === 0) return [];
    const members = await ClassMemberModel.findAll({ where: { classroomId, status: 'active' }, attributes: ['userId'] });
    const userIds = members.map((member) => member.userId);
    if (userIds.length === 0) return [];
    const [rows, profiles] = await Promise.all([
      ClassroomProblemDraftModel.findAll({
        where: { classroomId, problemId: { [Op.in]: problemIds }, userId: { [Op.in]: userIds } },
        attributes: ['classroomId', 'problemId', 'userId', 'code', 'updatedAt'],
        order: [['updatedAt', 'DESC']],
      }),
      ProfileModel.findAll({ where: { id: { [Op.in]: userIds } }, attributes: ['id', 'email'] }),
    ]);
    const emails = new Map(profiles.map((profile) => [profile.id, profile.email]));
    return rows.map((row) => toProblemDraft(row, emails.get(row.userId) ?? '', null));
  }
}
