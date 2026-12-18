import { literal, Op, type Order, type Transaction, type WhereOptions } from 'sequelize';
import {
  resolveProblemClassroomIds,
  type ProblemAttemptStatus,
  type ProblemDraft,
  type ProblemListQuery,
  type ProblemPage,
  type ProblemRunResult,
  type ProblemSubmissionSummary,
  type ProblemSummary,
} from '@starter/shared';
import { ProblemModel, ProblemRevisionModel } from '../../../database/models/problem.model.js';
import { ProblemClassroomModel } from '../../../database/models/problem-classroom.model.js';
import { ClassroomTopicModel } from '../../../database/models/classroom-topic.model.js';
import { ClassroomModel } from '../../../database/models/classroom.model.js';
import { ClassMemberModel } from '../../../database/models/class-member.model.js';
import { ProblemSubmissionModel } from '../../../database/models/problem-submission.model.js';
import type { ProblemRecord, ProblemRepository } from '../domain/problem-repository.js';

/** Xác định thứ tự sắp xếp danh sách bài tập theo tham số lọc hoặc ngữ cảnh mặc định. */
function resolveOrderClause(query: ProblemListQuery): Order {
  switch (query.sortBy) {
    case 'order_asc':
      return [['slug', 'ASC'], ['title', 'ASC'], ['createdAt', 'ASC']];
    case 'order_desc':
      return [['slug', 'DESC'], ['title', 'DESC'], ['createdAt', 'DESC']];
    case 'updated_desc':
      return [['updatedAt', 'DESC']];
    case 'difficulty_asc':
      return [
        literal("CASE difficulty WHEN 'easy' THEN 1 WHEN 'medium' THEN 2 WHEN 'hard' THEN 3 ELSE 4 END ASC"),
        ['slug', 'ASC'],
      ];
    case 'difficulty_desc':
      return [
        literal("CASE difficulty WHEN 'easy' THEN 1 WHEN 'medium' THEN 2 WHEN 'hard' THEN 3 ELSE 4 END DESC"),
        ['slug', 'ASC'],
      ];
    default:
      return query.classroomId || query.mine !== 'true'
        ? [['slug', 'ASC'], ['createdAt', 'ASC']]
        : [['updatedAt', 'DESC']];
  }
}

function toSummary(
  row: ProblemModel,
  myStatus?: ProblemAttemptStatus,
  classroomTopic?: { id: string | null; name: string | null },
): ProblemSummary {
  return {
    id: row.id, ownerId: row.ownerId, slug: row.slug, title: row.title,
    difficulty: row.difficulty, topic: row.topic, tags: row.tags,
    visibility: row.visibility, status: row.status,
    currentVersion: row.currentVersion, publishedVersion: row.publishedVersion,
    ...(myStatus ? { myStatus } : {}),
    ...(classroomTopic !== undefined
      ? { classroomTopicId: classroomTopic.id, classroomTopicName: classroomTopic.name }
      : {}),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSubmissionSummary(row: ProblemSubmissionModel): ProblemSubmissionSummary {
  return {
    id: row.id,
    problemId: row.problemId,
    status: row.status,
    passedCount: row.passedCount,
    totalCount: row.totalCount,
    score: row.score,
    maxScore: row.maxScore,
    durationMs: row.durationMs,
    createdAt: row.createdAt.toISOString(),
  };
}

function toRecord(row: ProblemModel): ProblemRecord {
  return { ...toSummary(row), classroomId: row.classroomId };
}

async function syncProblemClassrooms(
  problemId: string,
  classroomIds: string[],
  transaction: Transaction,
  classroomTopicIds?: Record<string, string | null>,
): Promise<void> {
  const existingRows = await ProblemClassroomModel.findAll({
    where: { problemId },
    attributes: ['classroomId', 'topicId'],
    transaction,
  });
  const existingTopicMap = new Map(existingRows.map((row) => [row.classroomId, row.topicId ?? null]));

  const requestedTopicIds = classroomTopicIds
    ? Object.values(classroomTopicIds).filter((value): value is string => Boolean(value))
    : [];
  const validTopicOwnerMap = new Map<string, string>();
  if (requestedTopicIds.length > 0) {
    const topicRows = await ClassroomTopicModel.findAll({
      where: { id: { [Op.in]: requestedTopicIds } },
      attributes: ['id', 'classroomId'],
      transaction,
    });
    for (const row of topicRows) {
      validTopicOwnerMap.set(row.id, row.classroomId);
    }
  }

  await ProblemClassroomModel.destroy({ where: { problemId }, transaction });
  if (classroomIds.length > 0) {
    await ProblemClassroomModel.bulkCreate(
      classroomIds.map((classroomId) => {
        let topicId = existingTopicMap.get(classroomId) ?? null;
        if (classroomTopicIds && Object.prototype.hasOwnProperty.call(classroomTopicIds, classroomId)) {
          const requested = classroomTopicIds[classroomId] ?? null;
          topicId = requested && validTopicOwnerMap.get(requested) === classroomId ? requested : null;
        }
        return { problemId, classroomId, topicId };
      }),
      { transaction },
    );
  }
}

/** Mọi truy vấn danh sách và chi tiết đều được lọc theo lớp được gán hoặc quyền sở hữu giáo viên. */
export class SequelizeProblemRepository implements ProblemRepository {
  private async resolveAccessScope(
    userId: string,
    isAdmin: boolean,
    query: ProblemListQuery,
  ): Promise<{
    access: WhereOptions;
    classroomTopicByProblem: Map<string, { id: string | null; name: string | null }>;
    matchedTopicProblemIds: string[] | null;
  } | null> {
    const classroomTopicByProblem = new Map<string, { id: string | null; name: string | null }>();
    let matchedTopicProblemIds: string[] | null = null;

    if (query.classroomId) {
      const ownsClass = isAdmin
        || Boolean(await ClassroomModel.findOne({ where: { id: query.classroomId, ownerId: userId }, attributes: ['id'] }));
      const isActiveMember = ownsClass
        || Boolean(await ClassMemberModel.findOne({ where: { classroomId: query.classroomId, userId, status: 'active' }, attributes: ['classroomId'] }));
      if (query.mine === 'true' ? !ownsClass : !isActiveMember) return null;

      const [assignments, classTopics] = await Promise.all([
        ProblemClassroomModel.findAll({
          where: { classroomId: query.classroomId },
          attributes: ['problemId', 'topicId'],
        }),
        ClassroomTopicModel.findAll({
          where: { classroomId: query.classroomId },
          attributes: ['id', 'name'],
        }),
      ]);
      const topicNameById = new Map(classTopics.map((item) => [item.id, item.name]));
      for (const item of assignments) {
        const tid = item.topicId ?? null;
        classroomTopicByProblem.set(item.problemId, {
          id: tid,
          name: tid ? (topicNameById.get(tid) ?? null) : null,
        });
      }

      const topicFiltered = assignments.filter((item) => {
        if (!query.topicId) return true;
        if (query.topicId === 'unassigned') return !item.topicId;
        return item.topicId === query.topicId;
      });
      const assignedIds = topicFiltered.map((item) => item.problemId);
      if (assignedIds.length === 0) return null;

      if (query.topic) {
        const needle = query.topic.toLowerCase();
        matchedTopicProblemIds = topicFiltered
          .filter((item) => {
            if (!item.topicId) return false;
            const name = topicNameById.get(item.topicId);
            return Boolean(name && name.toLowerCase().includes(needle));
          })
          .map((item) => item.problemId);
      }

      const access: WhereOptions = query.mine === 'true'
        ? (isAdmin
            ? { id: { [Op.in]: assignedIds }, status: { [Op.ne]: 'archived' } }
            : { ownerId: userId, id: { [Op.in]: assignedIds }, status: { [Op.ne]: 'archived' } })
        : { status: 'published', id: { [Op.in]: assignedIds } };
      return { access, classroomTopicByProblem, matchedTopicProblemIds };
    }

    if (query.mine === 'true' && query.unassignedClassroom === 'true') {
      const assignedRows = await ProblemClassroomModel.findAll({ attributes: ['problemId'] });
      const assignedIds = [...new Set(assignedRows.map((row) => row.problemId))];
      return {
        access: {
          ownerId: userId,
          status: { [Op.ne]: 'archived' },
          ...(assignedIds.length > 0 ? { id: { [Op.notIn]: assignedIds } } : {}),
        },
        classroomTopicByProblem,
        matchedTopicProblemIds,
      };
    }

    if (query.mine === 'true') {
      return { access: { ownerId: userId }, classroomTopicByProblem, matchedTopicProblemIds };
    }

    if (isAdmin) {
      return { access: {}, classroomTopicByProblem, matchedTopicProblemIds };
    }

    const [memberships, ownedClasses] = await Promise.all([
      ClassMemberModel.findAll({ where: { userId, status: 'active' }, attributes: ['classroomId'] }),
      ClassroomModel.findAll({ where: { ownerId: userId }, attributes: ['id'] }),
    ]);
    const classIds = [...new Set([...memberships.map((m) => m.classroomId), ...ownedClasses.map((c) => c.id)])];
    if (classIds.length === 0) return null;
    const assignments = await ProblemClassroomModel.findAll({
      where: { classroomId: { [Op.in]: classIds } },
      attributes: ['problemId'],
    });
    const assignedIds = [...new Set(assignments.map((item) => item.problemId))];
    if (assignedIds.length === 0) return null;
    return {
      access: { status: 'published', id: { [Op.in]: assignedIds } },
      classroomTopicByProblem,
      matchedTopicProblemIds,
    };
  }

  async topics(userId: string, isAdmin: boolean, query: ProblemListQuery): Promise<string[]> {
    const scope = await this.resolveAccessScope(userId, isAdmin, query);
    if (!scope) return [];
    const rows = await ProblemModel.findAll({
      where: scope.access,
      attributes: ['topic'],
      raw: true,
    });
    return [...new Set(rows.map((row) => row.topic.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  }

  async list(userId: string, isAdmin: boolean, query: ProblemListQuery): Promise<ProblemPage> {
    const empty = { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    const scope = await this.resolveAccessScope(userId, isAdmin, query);
    if (!scope) return empty;
    const { access, classroomTopicByProblem, matchedTopicProblemIds } = scope;

    const filters: WhereOptions[] = [access];
    if (query.search) filters.push({ [Op.or]: [{ title: { [Op.iLike]: `%${query.search}%` } }, { slug: { [Op.iLike]: `%${query.search}%` } }] });
    if (query.topic) {
      if (query.classroomId) {
        filters.push(
          matchedTopicProblemIds && matchedTopicProblemIds.length > 0
            ? { [Op.or]: [{ topic: { [Op.iLike]: `%${query.topic}%` } }, { id: { [Op.in]: matchedTopicProblemIds } }] }
            : { topic: { [Op.iLike]: `%${query.topic}%` } },
        );
      } else {
        filters.push({ topic: { [Op.iLike]: `%${query.topic}%` } });
      }
    }
    if (query.difficulty) filters.push({ difficulty: query.difficulty });
    if (query.status && (query.mine === 'true' || isAdmin)) {
      filters.push({ status: query.status });
    }
    const orderClause = resolveOrderClause(query);
    const { rows, count } = await ProblemModel.findAndCountAll({
      where: { [Op.and]: filters },
      order: orderClause,
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    });
    const statusMap = new Map<string, ProblemAttemptStatus>();
    if (rows.length > 0) {
      const submissions = await ProblemSubmissionModel.findAll({
        where: { userId, problemId: { [Op.in]: rows.map((row) => row.id) } },
        attributes: ['problemId', 'status'],
      });
      for (const sub of submissions) {
        const current = statusMap.get(sub.problemId);
        if (sub.status === 'passed') {
          statusMap.set(sub.problemId, 'passed');
        } else if (current !== 'passed') {
          statusMap.set(sub.problemId, 'attempted');
        }
      }
    }
    return {
      items: rows.map((row) =>
        toSummary(
          row,
          statusMap.get(row.id) ?? 'not_started',
          query.classroomId ? (classroomTopicByProblem.get(row.id) ?? { id: null, name: null }) : undefined,
        ),
      ),
      total: count,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async find(identifier: string): Promise<ProblemRecord | null> {
    const row = await ProblemModel.findOne({ where: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier) ? { id: identifier } : { slug: identifier } });
    return row ? toRecord(row) : null;
  }

  async revision(problemId: string, version: number): Promise<ProblemDraft | null> {
    const row = await ProblemRevisionModel.findOne({ where: { problemId, version } });
    return row?.snapshot ?? null;
  }

  async assignedClassroomIds(problemId: string): Promise<string[]> {
    const rows = await ProblemClassroomModel.findAll({ where: { problemId }, attributes: ['classroomId'] });
    return rows.map((row) => row.classroomId);
  }

  async assignedClassroomTopics(problemId: string): Promise<Record<string, string | null>> {
    const rows = await ProblemClassroomModel.findAll({
      where: { problemId },
      attributes: ['classroomId', 'topicId'],
    });
    const map: Record<string, string | null> = {};
    for (const row of rows) {
      map[row.classroomId] = row.topicId ?? null;
    }
    return map;
  }

  async canMemberAccess(problemId: string, userId: string): Promise<boolean> {
    const assignments = await ProblemClassroomModel.findAll({ where: { problemId }, attributes: ['classroomId'] });
    if (assignments.length === 0) return false;
    const classroomIds = assignments.map((item) => item.classroomId);
    const activeMembership = await ClassMemberModel.findOne({
      where: { classroomId: { [Op.in]: classroomIds }, userId, status: 'active' },
      attributes: ['classroomId'],
    });
    return Boolean(activeMembership);
  }

  async ownsClassroom(classroomId: string, userId: string): Promise<boolean> {
    return Boolean(await ClassroomModel.findOne({ where: { id: classroomId, ownerId: userId, status: 'active' }, attributes: ['id'] }));
  }

  async activeClassroom(classroomId: string): Promise<boolean> {
    return Boolean(await ClassroomModel.findOne({ where: { id: classroomId, status: 'active' }, attributes: ['id'] }));
  }

  async belongsToClassroom(classroomId: string, userId: string): Promise<boolean> {
    return Boolean(await ClassMemberModel.findOne({ where: { classroomId, userId, status: 'active' }, attributes: ['classroomId'] }));
  }

  async create(ownerId: string, draft: ProblemDraft): Promise<ProblemRecord> {
    const classroomIds = resolveProblemClassroomIds(draft);
    return ProblemModel.sequelize!.transaction(async (transaction) => {
      const row = await ProblemModel.create({
        ownerId, slug: draft.slug, title: draft.title, difficulty: draft.difficulty,
        topic: draft.topic, tags: draft.tags, visibility: draft.visibility,
        classroomId: classroomIds[0] ?? null,
      }, { transaction });
      await ProblemRevisionModel.create({ problemId: row.id, version: 1, snapshot: draft }, { transaction });
      await syncProblemClassrooms(row.id, classroomIds, transaction, draft.classroomTopicIds);
      return toRecord(row);
    });
  }

  async save(id: string, expectedVersion: number, draft: ProblemDraft): Promise<ProblemRecord | 'conflict'> {
    const classroomIds = resolveProblemClassroomIds(draft);
    return ProblemModel.sequelize!.transaction(async (transaction) => {
      const row = await ProblemModel.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!row || row.currentVersion !== expectedVersion || row.status === 'archived') return 'conflict';
      const version = expectedVersion + 1;
      await ProblemRevisionModel.create({ problemId: id, version, snapshot: draft }, { transaction });
      if (!row.publishedVersion) {
        await row.update({
          currentVersion: version,
          slug: draft.slug, title: draft.title, difficulty: draft.difficulty,
          topic: draft.topic, tags: draft.tags, visibility: draft.visibility,
          classroomId: classroomIds[0] ?? null,
        }, { transaction });
        await syncProblemClassrooms(id, classroomIds, transaction, draft.classroomTopicIds);
      } else {
        await row.update({ currentVersion: version }, { transaction });
      }
      return toRecord(row);
    });
  }

  async publish(id: string, expectedVersion: number): Promise<ProblemRecord | 'conflict'> {
    return ProblemModel.sequelize!.transaction(async (transaction) => {
      const row = await ProblemModel.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!row || row.currentVersion !== expectedVersion || row.status === 'archived') return 'conflict';
      const revision = await ProblemRevisionModel.findOne({ where: { problemId: id, version: expectedVersion }, transaction });
      if (!revision) return 'conflict';
      const draft = revision.snapshot;
      const classroomIds = resolveProblemClassroomIds(draft);
      await row.update({
        slug: draft.slug, title: draft.title, difficulty: draft.difficulty,
        topic: draft.topic, tags: draft.tags, visibility: draft.visibility,
        classroomId: classroomIds[0] ?? null, status: 'published', publishedVersion: expectedVersion,
      }, { transaction });
      await syncProblemClassrooms(id, classroomIds, transaction, draft.classroomTopicIds);
      return toRecord(row);
    });
  }

  async archive(id: string): Promise<ProblemRecord> {
    const row = await ProblemModel.findByPk(id);
    if (!row) throw new Error('Problem disappeared during archive');
    await row.update({ status: 'archived' });
    return toRecord(row);
  }

  async createSubmission({
    problemId,
    userId,
    code,
    result,
  }: {
    problemId: string;
    userId: string;
    code: string;
    result: ProblemRunResult;
  }): Promise<ProblemSubmissionSummary> {
    const row = await ProblemSubmissionModel.create({
      problemId,
      userId,
      code,
      status: result.status,
      passedCount: result.passedCount,
      totalCount: result.totalCount,
      score: result.score,
      maxScore: result.maxScore,
      durationMs: result.durationMs,
      result,
    });
    return toSubmissionSummary(row);
  }

  async listSubmissions(problemId: string, userId: string): Promise<ProblemSubmissionSummary[]> {
    const rows = await ProblemSubmissionModel.findAll({
      where: { problemId, userId },
      order: [['createdAt', 'DESC']],
      limit: 10,
    });
    return rows.map(toSubmissionSummary);
  }
}
