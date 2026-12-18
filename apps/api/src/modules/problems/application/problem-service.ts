import {
  ERROR_CODES,
  resolveProblemClassroomIds,
  type ProblemDraft,
  type ProblemFreeformRunResult,
  type ProblemHintInput,
  type ProblemHintResult,
  type ProblemListQuery,
  type ProblemSubmissionSummary,
  type ProblemSubmitResult,
} from '@starter/shared';
import { AppError } from '../../../common/errors/app-error.js';
import type { AuthUser } from '../../../infrastructure/auth/middleware.js';
import { LocalPythonRunner, type PythonRunner } from '../../../infrastructure/judge/python-runner.js';
import type { ProblemRecord, ProblemRepository } from '../domain/problem-repository.js';
import { analyzeProblemHint } from './problem-hint.js';

/** Chỉ cho phép học sinh xem bài đã xuất bản được gán trực tiếp vào lớp của mình; tách bản nháp giáo viên. */
export class ProblemService {
  constructor(
    private readonly repository: ProblemRepository,
    private readonly runner: PythonRunner = new LocalPythonRunner(),
  ) {}

  list(user: AuthUser, query: ProblemListQuery) {
    return this.repository.list(user.id, user.role === 'admin', query);
  }

  /** Trả về danh sách chủ đề gốc duy nhất trong phạm vi bài tập người dùng được xem. */
  topics(user: AuthUser, query: ProblemListQuery) {
    return this.repository.topics(user.id, user.role === 'admin', query);
  }

  async detail(user: AuthUser, identifier: string) {
    const { problem, draft, editable } = await this.readable(user, identifier);
    const assigned = editable ? resolveProblemClassroomIds(draft) : [];
    const classroomTopicIds = editable ? await this.repository.assignedClassroomTopics(problem.id) : {};
    const dbClassroomIds = editable ? await this.repository.assignedClassroomIds(problem.id) : [];
    const classroomIds = editable
      ? [...new Set([...assigned, ...dbClassroomIds, ...Object.keys(classroomTopicIds)])]
      : [];
    return {
      id: problem.id, ownerId: problem.ownerId, slug: draft.slug, title: draft.title,
      difficulty: draft.difficulty, topic: draft.topic, tags: draft.tags,
      visibility: draft.visibility, status: problem.status,
      currentVersion: problem.currentVersion, publishedVersion: problem.publishedVersion,
      updatedAt: problem.updatedAt, contentMd: draft.contentMd,
      language: draft.language, judgeMode: draft.judgeMode, codeRules: draft.codeRules ?? [], starterCode: draft.starterCode,
      tests: editable ? draft.tests : draft.tests.filter((test) => test.visibility === 'sample'),
      editable,
      ...(editable ? {
        referenceCode: draft.referenceCode,
        teacherSolution: draft.teacherSolution ?? null,
        classroomId: classroomIds[0] ?? draft.classroomId ?? null,
        classroomIds,
        classroomTopicIds,
      } : {}),
    };
  }

  /** Chạy thử code tự do theo kiểu Run & Debug (hỗ trợ print và stdin tùy chọn, không chấm đúng/sai). */
  async run(user: AuthUser, identifier: string, code: string, customInput = ''): Promise<ProblemFreeformRunResult> {
    await this.readable(user, identifier);
    const free = await this.runner.runFreeform({ code, customInput });
    return {
      executed: free.passed,
      stdout: free.stdout,
      error: free.error,
      durationMs: free.durationMs,
    };
  }

  /** Chấm toàn bộ test (sample + hidden) theo output và quy tắc AST, đồng thời lưu lịch sử bài nộp. */
  async submit(user: AuthUser, identifier: string, code: string): Promise<ProblemSubmitResult> {
    const { problem, draft, editable } = await this.readable(user, identifier);
    if (draft.tests.length === 0) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Problem has no test cases configured');
    }
    const run = await this.runner.evaluateProblem({
      code,
      judgeMode: draft.judgeMode,
      referenceCode: draft.referenceCode,
      codeRules: draft.codeRules ?? [],
      tests: draft.tests,
      hideHiddenDetails: !editable,
    });
    const submission = await this.repository.createSubmission({
      problemId: problem.id,
      userId: user.id,
      code,
      result: run,
    });
    return { submission, run };
  }

  /** Phân tích code/lỗi của học sinh để gợi ý hướng sửa từng bước (không tiết lộ đáp án mẫu). */
  async hint(user: AuthUser, identifier: string, input: ProblemHintInput): Promise<ProblemHintResult> {
    const { draft } = await this.readable(user, identifier);
    return analyzeProblemHint(draft, input);
  }

  /** Lấy danh sách các lần nộp gần nhất của chính người dùng hiện tại cho bài tập. */
  async submissions(user: AuthUser, identifier: string): Promise<ProblemSubmissionSummary[]> {
    const { problem } = await this.readable(user, identifier);
    return this.repository.listSubmissions(problem.id, user.id);
  }

  private async readable(user: AuthUser, identifier: string) {
    const problem = await this.repository.find(identifier);
    if (!problem) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Problem not found');
    const editable = this.canManage(user, problem);
    if (!editable) {
      if (problem.status !== 'published' || !problem.publishedVersion) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Problem not found');
      }
      if (!await this.repository.canMemberAccess(problem.id, user.id)) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Problem not found');
      }
    }
    const version = editable ? problem.currentVersion : problem.publishedVersion!;
    const draft = await this.repository.revision(problem.id, version);
    if (!draft) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Problem not found');
    return { problem, draft, editable };
  }

  async create(user: AuthUser, draft: ProblemDraft) {
    this.checkSolutionOwnership(user, draft, null);
    await this.checkClassroom(user, draft);
    return this.repository.create(user.id, draft);
  }

  async save(user: AuthUser, id: string, expectedVersion: number, draft: ProblemDraft) {
    const problem = await this.managed(user, id);
    const current = await this.repository.revision(id, problem.currentVersion);
    this.checkSolutionOwnership(user, draft, current?.teacherSolution ?? null);
    await this.checkClassroom(user, draft);
    const result = await this.repository.save(id, expectedVersion, draft);
    if (result === 'conflict') throw new AppError(409, ERROR_CODES.CONFLICT, 'Problem was changed in another tab');
    return result;
  }

  /** Chỉ trả về thông tin file đáp án nhị phân cho chủ bài hoặc admin. */
  async solutionFile(user: AuthUser, id: string) {
    const problem = await this.managed(user, id);
    const draft = await this.repository.revision(problem.id, problem.currentVersion);
    const solution = draft?.teacherSolution;
    if (!solution || solution.format === 'markdown') {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Solution file not found');
    }
    return solution;
  }

  async publish(user: AuthUser, id: string, expectedVersion: number) {
    await this.managed(user, id);
    const draft = await this.repository.revision(id, expectedVersion);
    if (!draft) throw new AppError(409, ERROR_CODES.CONFLICT, 'Problem was changed in another tab');
    await this.checkClassroom(user, draft);
    if (!draft.contentMd.trim() || !draft.referenceCode.trim() || !draft.tests.some((test) => test.visibility === 'sample' && test.expected.trim()) || !draft.tests.some((test) => test.visibility === 'hidden' && test.expected.trim())) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Publish requires content, reference code, sample and hidden tests');
    }
    const result = await this.repository.publish(id, expectedVersion);
    if (result === 'conflict') throw new AppError(409, ERROR_CODES.CONFLICT, 'Problem was changed in another tab');
    return result;
  }

  async archive(user: AuthUser, id: string) {
    await this.managed(user, id);
    return this.repository.archive(id);
  }

  private canManage(user: AuthUser, problem: ProblemRecord): boolean {
    return user.id === problem.ownerId || user.role === 'admin';
  }

  private async managed(user: AuthUser, id: string): Promise<ProblemRecord> {
    const problem = await this.repository.find(id);
    if (!problem || !this.canManage(user, problem)) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Problem not found');
    return problem;
  }

  private checkSolutionOwnership(user: AuthUser, draft: ProblemDraft, existing: ProblemDraft['teacherSolution'] | null): void {
    const solution = draft.teacherSolution;
    if (!solution || solution.format === 'markdown') return;
    const ownsUploadedFile = solution.storagePath.startsWith(`${user.id}/`);
    const keepsExistingFile = existing && existing.format !== 'markdown' && existing.storagePath === solution.storagePath;
    if (!ownsUploadedFile && !keepsExistingFile) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Solution file is not owned by this user');
    }
  }

  private async checkClassroom(user: AuthUser, draft: ProblemDraft): Promise<void> {
    const classroomIds = resolveProblemClassroomIds(draft);
    for (const classroomId of classroomIds) {
      const allowed = user.role === 'admin'
        ? await this.repository.activeClassroom(classroomId)
        : await this.repository.ownsClassroom(classroomId, user.id);
      if (!allowed) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Classroom is not owned by this teacher');
      }
    }
  }
}
