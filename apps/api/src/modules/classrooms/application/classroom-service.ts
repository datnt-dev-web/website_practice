import { createHash, randomBytes } from 'node:crypto';
import { AppError } from '../../../common/errors/app-error.js';
import {
  ERROR_CODES,
  accountName,
  type ClassroomFileInput,
  type ClassroomInput,
  type ClassroomLiveRunResult,
  type ClassroomLiveSession,
  type ClassroomLiveSessionRunInput,
  type ClassroomLiveSessionStartInput,
  type ClassroomLiveSessionStateInput,
  type ClassroomProblemDraft,
  type ClassroomProblemDraftSave,
  type ClassroomPracticeEssayGrade,
  type ClassroomPracticeEssayRunResult,
  type ClassroomPracticeGradeResult,
  type ClassroomPracticeInput,
  type ClassroomPracticeSet,
  type ClassroomPracticeSubmissionSnapshot,
  type ClassroomResultsOverview,
  type ClassroomStudentPracticeSubmission,
  type ClassroomTopic,
  type ClassroomTopicFilterInput,
  type ClassroomTopicFilterState,
  type ClassroomTopicOverview,
  type ClassroomUpdate,
  type PracticeEssayQuestion,
  type PracticeSubmissionReview,
} from '@starter/shared';
import type { AuthUser } from '../../../infrastructure/auth/middleware.js';
import { LocalPythonRunner, type PythonRunner } from '../../../infrastructure/judge/python-runner.js';
import type { ClassroomPracticeRecord, ClassroomRecord, ClassroomRepository } from '../domain/classroom-repository.js';

const codeHash = (code: string) => createHash('sha256').update(code.toUpperCase()).digest('hex');
const newCode = () => randomBytes(8).toString('hex').toUpperCase();

/** Kiểm tra quyền theo quan hệ sở hữu/thành viên trước khi trả dữ liệu lớp, tài liệu và đề luyện tập. */
export class ClassroomService {
  constructor(
    private readonly repository: ClassroomRepository,
    private readonly runner: PythonRunner = new LocalPythonRunner(),
  ) {}

  private canManage(user: AuthUser, classroom: ClassroomRecord): boolean {
    return user.id === classroom.ownerId || user.role === 'admin' || Boolean(user.roles?.includes('admin'));
  }

  async list(user: AuthUser) {
    const classes = await this.repository.list(user.id);
    return Promise.all(classes.map(async (item) => this.publicClass(item, user)));
  }

  private async publicClass(item: ClassroomRecord, user: AuthUser) {
    return {
      id: item.id, ownerId: item.ownerId, name: item.name, classCode: item.classCode,
      schoolYear: item.schoolYear, description: item.description, joinPolicy: item.joinPolicy,
      status: item.status, createdAt: item.createdAt, updatedAt: item.updatedAt,
      memberStatus: this.canManage(user, item) ? 'owner' as const : await this.repository.memberStatus(item.id, user.id) ?? undefined,
    };
  }

  async find(user: AuthUser, id: string) {
    const classroom = await this.repository.find(id);
    if (!classroom) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Classroom not found');
    if (!this.canManage(user, classroom) && !['active', 'pending'].includes(await this.repository.memberStatus(id, user.id) ?? '')) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Classroom not found');
    }
    return this.publicClass(classroom, user);
  }

  async create(user: AuthUser, input: ClassroomInput) {
    const code = newCode();
    const classroom = await this.repository.create(user.id, input, codeHash(code));
    return { ...await this.publicClass(classroom, user), joinCode: code };
  }

  async update(user: AuthUser, id: string, input: ClassroomUpdate) {
    const classroom = await this.managed(user, id);
    if (classroom.status === 'archived') throw new AppError(409, ERROR_CODES.CONFLICT, 'Archived classroom cannot be edited');
    return this.publicClass(await this.repository.update(id, input), user);
  }

  async rotateCode(user: AuthUser, id: string) {
    const classroom = await this.managed(user, id);
    if (classroom.status !== 'active') throw new AppError(409, ERROR_CODES.CONFLICT, 'Classroom is archived');
    const code = newCode();
    await this.repository.rotateCode(id, codeHash(code));
    return { joinCode: code };
  }

  async join(user: AuthUser, code: string) {
    const classroom = await this.repository.findByCodeHash(codeHash(code));
    if (!classroom || classroom.status !== 'active') throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Join code not found');
    if (classroom.ownerId === user.id) throw new AppError(409, ERROR_CODES.CONFLICT, 'You already own this classroom');
    const status = await this.repository.join(classroom.id, user.id, classroom.joinPolicy === 'open' ? 'active' : 'pending', codeHash(code));
    if (!status) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Join code not found');
    if (status === 'removed' || status === 'rejected') throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You cannot rejoin this classroom');
    return { classroom: await this.publicClass(classroom, user), status };
  }

  async members(user: AuthUser, id: string) {
    await this.managed(user, id);
    return this.repository.members(id);
  }

  async changeMember(user: AuthUser, id: string, memberId: string, status: 'active' | 'rejected' | 'removed', reason: string | null) {
    await this.managed(user, id);
    if (memberId === user.id) throw new AppError(409, ERROR_CODES.CONFLICT, 'Owner is not a class member');
    const result = await this.repository.changeMember(user.id, id, memberId, status, reason);
    if (result === 'missing') throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Member not found');
    if (result === 'invalid') throw new AppError(409, ERROR_CODES.CONFLICT, 'Member status has changed');
  }

  async listFiles(user: AuthUser, id: string) {
    await this.activeAccess(user, id);
    return this.repository.listFiles(id);
  }

  async createFile(user: AuthUser, id: string, input: ClassroomFileInput) {
    await this.managed(user, id);
    if (input.file.format !== 'markdown' && !input.file.storagePath.startsWith(`${user.id}/`)) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Solution file is not owned by this user');
    }
    return this.repository.createFile(id, user.id, input);
  }

  async downloadFileMeta(user: AuthUser, id: string, fileId: string) {
    await this.activeAccess(user, id);
    const item = await this.repository.findFile(id, fileId);
    if (!item || item.file.format === 'markdown') {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Classroom file not found');
    }
    return item.file;
  }

  async deleteFile(user: AuthUser, id: string, fileId: string) {
    await this.managed(user, id);
    if (!await this.repository.deleteFile(id, fileId)) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Classroom file not found');
    }
  }

  async listPracticeSets(user: AuthUser, id: string): Promise<ClassroomPracticeSet[]> {
    const classroom = await this.activeAccess(user, id);
    const canManage = this.canManage(user, classroom);
    const [sets, submissions] = await Promise.all([
      this.repository.listPracticeSets(id),
      this.repository.listPracticeSubmissions(id, user.id),
    ]);
    return sets.map((set) => this.sanitizePracticeSet(set, canManage, submissions.get(set.id) ?? null));
  }

  async createPracticeSet(user: AuthUser, id: string, input: ClassroomPracticeInput) {
    await this.managed(user, id);
    await this.checkPracticeProblemIds(id, input);
    return this.repository.createPracticeSet(id, user.id, input);
  }

  async updatePracticeSet(user: AuthUser, id: string, setId: string, input: ClassroomPracticeInput) {
    await this.managed(user, id);
    await this.checkPracticeProblemIds(id, input);
    const updated = await this.repository.updatePracticeSet(id, setId, input);
    if (!updated) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Practice set not found');
    return updated;
  }

  async deletePracticeSet(user: AuthUser, id: string, setId: string) {
    await this.managed(user, id);
    if (!await this.repository.deletePracticeSet(id, setId)) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Practice set not found');
    }
  }

  /** Chạy thử câu tự luận / lập trình theo kiểu Run & Debug (hỗ trợ print và stdin, không chấm đúng/sai). */
  async runPracticeEssay(
    user: AuthUser,
    id: string,
    setId: string,
    payload: { questionId: string; code: string; customInput: string },
  ): Promise<ClassroomPracticeEssayRunResult> {
    const classroom = await this.activeAccess(user, id);
    const set = await this.repository.findPracticeSet(id, setId);
    if (!set) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Practice set not found');
    if (set.status !== 'open' && !this.canManage(user, classroom)) {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'Practice set is closed');
    }

    const essayFromQuestions = set.questions.find(
      (q): q is PracticeEssayQuestion => q.id === payload.questionId && q.type === 'essay',
    );
    const legacyProblem = set.questions.length === 0 ? set.problems.find((p) => p.id === payload.questionId) : undefined;
    if (!essayFromQuestions && !legacyProblem) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Question not found');
    }

    const free = await this.runner.runFreeform({ code: payload.code, customInput: payload.customInput });
    return {
      questionId: payload.questionId,
      status: free.passed ? 'executed' : 'error',
      stdout: free.stdout,
      error: free.error,
      durationMs: free.durationMs,
    };
  }

  /** Chấm điểm trắc nghiệm + kiểm tra đầu ra phần tự luận ở backend và lưu trạng thái Đã làm cho học sinh. */
  async submitPracticeSet(
    user: AuthUser,
    id: string,
    setId: string,
    answers: Record<string, number>,
    essayCodes: Record<string, string> = {},
  ): Promise<ClassroomPracticeGradeResult> {
    const classroom = await this.activeAccess(user, id);
    const set = await this.repository.findPracticeSet(id, setId);
    if (!set) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Practice set not found');
    const canManage = this.canManage(user, classroom);
    if (set.status !== 'open' && !canManage) {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'Practice set is closed');
    }
    if (set.dueAt && Date.now() > Date.parse(set.dueAt) && !canManage) {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'Practice set deadline has passed');
    }
    if (set.maxAttempts !== null && set.maxAttempts !== undefined && !canManage) {
      const used = await this.repository.countPracticeSubmissionsForUser(setId, user.id);
      if (used >= set.maxAttempts) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Maximum attempts reached');
      }
    }

    let score = 0;
    let maxScore = 0;
    let correctCount = 0;
    const mcqs = set.questions.filter((q) => q.type === 'mcq');
    const results = mcqs.map((q) => {
      const selected = typeof answers[q.id] === 'number' ? answers[q.id]! : null;
      const isCorrect = selected === q.correctIndex;
      maxScore += q.points;
      if (isCorrect) {
        score += q.points;
        correctCount += 1;
      }
      return {
        questionId: q.id,
        selectedIndex: selected,
        correctIndex: q.correctIndex,
        isCorrect,
        explanation: q.explanation ?? '',
        points: q.points,
      };
    });

    const essays = set.questions.length > 0
      ? set.questions
          .filter((q): q is PracticeEssayQuestion => q.type === 'essay')
          .map((q) => ({ id: q.id, title: q.title, sourceProblemId: q.sourceProblemId }))
      : set.problems.map((p) => ({ id: p.id, title: p.title, sourceProblemId: p.id }));

    let essayPassedCount = 0;
    const essayResults: ClassroomPracticeEssayGrade[] = [];
    for (const essay of essays) {
      const code = (essayCodes[essay.id] ?? '').trim();
      if (!code) {
        essayResults.push({
          questionId: essay.id,
          title: essay.title,
          status: 'submitted',
          passedCount: 0,
          totalCount: 0,
          message: 'Chưa có bài làm code.',
        });
        continue;
      }

      if (essay.sourceProblemId) {
        const draft = await this.repository.findPublishedProblemDraft(essay.sourceProblemId);
        if (draft && draft.tests.length > 0) {
          const run = await this.runner.evaluateProblem({
            code,
            judgeMode: draft.judgeMode,
            referenceCode: draft.referenceCode,
            codeRules: draft.codeRules ?? [],
            tests: draft.tests,
            hideHiddenDetails: !canManage,
          });
          const passedAll = run.status === 'passed';
          if (passedAll) essayPassedCount += 1;
          essayResults.push({
            questionId: essay.id,
            title: essay.title,
            status: passedAll ? 'passed' : run.compileError ? 'error' : 'failed',
            passedCount: run.passedCount,
            totalCount: run.totalCount,
            message: run.compileError
              ? run.compileError
              : `Đạt ${run.passedCount}/${run.totalCount} test.`,
          });
          continue;
        }
      }

      const free = await this.runner.runFreeform({ code });
      if (free.passed) {
        essayPassedCount += 1;
        essayResults.push({
          questionId: essay.id,
          title: essay.title,
          status: 'submitted',
          passedCount: 1,
          totalCount: 1,
          message: 'Đã lưu bài làm và kiểm tra cú pháp Python hợp lệ.',
        });
      } else {
        essayResults.push({
          questionId: essay.id,
          title: essay.title,
          status: 'error',
          passedCount: 0,
          totalCount: 1,
          message: free.error ?? 'Lỗi thực thi Python.',
        });
      }
    }

    const submittedAt = new Date().toISOString();
    const gradeResult: ClassroomPracticeGradeResult = {
      score,
      maxScore,
      correctCount,
      totalMcq: mcqs.length,
      essayPassedCount,
      essayTotal: essays.length,
      submittedAt,
      results,
      essayResults,
    };

    await this.repository.savePracticeSubmission({
      practiceSetId: setId,
      classroomId: id,
      userId: user.id,
      mcqAnswers: answers,
      essayCodes,
      result: gradeResult,
    });

    return gradeResult;
  }

  /** Chỉ trả chi tiết bài làm lần gần nhất (kèm đáp án & giải thích) khi người dùng đã nộp bài. */
  async myPracticeSubmission(user: AuthUser, id: string, setId: string): Promise<PracticeSubmissionReview> {
    await this.activeAccess(user, id);
    const set = await this.repository.findPracticeSet(id, setId);
    if (!set) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Practice set not found');
    const review = await this.repository.findPracticeSubmissionForUser(setId, user.id);
    if (!review) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Practice submission not found');
    return review;
  }

  /** Bảng tổng hợp tiến độ & điểm của tất cả học sinh trong lớp dành cho giáo viên/admin. */
  async resultsOverview(user: AuthUser, id: string): Promise<ClassroomResultsOverview> {
    await this.managed(user, id);
    return this.repository.getResultsOverview(id);
  }

  /** Danh sách bài nộp mới nhất của từng học sinh trong một đề luyện tập để giáo viên chấm tự luận. */
  async practiceSetSubmissions(user: AuthUser, id: string, setId: string): Promise<ClassroomStudentPracticeSubmission[]> {
    await this.managed(user, id);
    const set = await this.repository.findPracticeSet(id, setId);
    if (!set) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Practice set not found');
    return this.repository.listPracticeSetStudentSubmissions(id, setId);
  }

  /** Giáo viên chấm điểm và ghi nhận xét cho bài nộp luyện tập của học sinh. */
  async gradePracticeSubmission(
    user: AuthUser,
    id: string,
    setId: string,
    submissionId: string,
    teacherScore: number | null,
    teacherFeedback: string,
  ): Promise<ClassroomStudentPracticeSubmission> {
    await this.managed(user, id);
    const updated = await this.repository.gradePracticeSubmission(id, setId, submissionId, user.id, teacherScore, teacherFeedback);
    if (!updated) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Practice submission not found');
    return updated;
  }

  /** Lấy danh sách chủ đề của lớp học và số lượng bài tập theo từng chủ đề. */
  async topicOverview(user: AuthUser, id: string): Promise<ClassroomTopicOverview> {
    const classroom = await this.activeAccess(user, id);
    return this.repository.getTopicOverview(id, this.canManage(user, classroom));
  }

  /** Tạo chủ đề mới cho lớp học do giáo viên sở hữu. */
  async createTopic(user: AuthUser, id: string, name: string): Promise<ClassroomTopic> {
    await this.managed(user, id);
    return this.repository.createTopic(id, user.id, name);
  }

  /** Đổi tên chủ đề trong lớp học. */
  async renameTopic(user: AuthUser, id: string, topicId: string, name: string): Promise<ClassroomTopic> {
    await this.managed(user, id);
    const updated = await this.repository.renameTopic(id, topicId, name);
    if (!updated) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Topic not found');
    return updated;
  }

  /** Xóa chủ đề của lớp học; các bài thuộc chủ đề sẽ trở về trạng thái chưa phân chủ đề. */
  async deleteTopic(user: AuthUser, id: string, topicId: string): Promise<void> {
    await this.managed(user, id);
    const deleted = await this.repository.deleteTopic(id, topicId);
    if (!deleted) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Topic not found');
  }

  /** Gán bài tập có sẵn vào chủ đề của lớp học hoặc chuyển sang chủ đề khác. */
  async assignProblemToTopic(
    user: AuthUser,
    id: string,
    problemId: string,
    topicId: string | null,
  ): Promise<void> {
    await this.managed(user, id);
    const isAdmin = user.role === 'admin' || Boolean(user.roles?.includes('admin'));
    await this.repository.assignProblemToTopic(id, problemId, topicId, user.id, isAdmin);
  }

  /** Gỡ bài tập khỏi lớp học (giữ nguyên bài trong kho cá nhân của giáo viên). */
  async removeProblemFromClassroom(user: AuthUser, id: string, problemId: string): Promise<void> {
    await this.managed(user, id);
    const isAdmin = user.role === 'admin' || Boolean(user.roles?.includes('admin'));
    const removed = await this.repository.removeProblemFromClassroom(id, problemId, user.id, isAdmin);
    if (!removed) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Problem not found');
  }

  /** Đọc bộ lọc chủ đề đã lưu trong database của người dùng hiện tại trong lớp học. */
  async topicFilter(user: AuthUser, id: string): Promise<ClassroomTopicFilterState> {
    await this.activeAccess(user, id);
    return this.repository.getTopicFilter(id, user.id);
  }

  /** Lưu bộ lọc chủ đề đang chọn của người dùng vào database để giữ nguyên khi tải lại trang. */
  async saveTopicFilter(
    user: AuthUser,
    id: string,
    input: ClassroomTopicFilterInput,
  ): Promise<ClassroomTopicFilterState> {
    await this.activeAccess(user, id);
    return this.repository.saveTopicFilter(id, user.id, input);
  }

  /** Đọc trạng thái phiên code trực tiếp (Live IDE) của lớp học. */
  async liveSession(user: AuthUser, id: string): Promise<ClassroomLiveSession> {
    await this.activeAccess(user, id);
    return this.repository.getLiveSession(id);
  }

  /** Giáo viên mở hoặc cập nhật bài tập cho phiên code trực tiếp. */
  async startLiveSession(
    user: AuthUser,
    id: string,
    input: ClassroomLiveSessionStartInput,
  ): Promise<ClassroomLiveSession> {
    await this.managed(user, id);
    let initialCode: string | undefined;
    if (input.problemId) {
      const belongs = await this.repository.problemsBelongToClassroom(id, [input.problemId]);
      if (!belongs) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Practice set problems must be published in this classroom');
      }
      if (input.resetCode) {
        if (input.initialCode !== undefined) {
          initialCode = input.initialCode;
        } else {
          const draft = await this.repository.findPublishedProblemDraft(input.problemId);
          initialCode = draft?.starterCode ?? '';
        }
      }
    } else if (input.resetCode) {
      initialCode = input.initialCode ?? '# Viết mã nguồn Python tại đây\n';
    }
    return this.repository.startLiveSession(id, user.id, input, initialCode);
  }

  /** Giáo viên kết thúc phiên code trực tiếp và thu hồi toàn bộ quyền sửa tạm thời của học sinh. */
  async endLiveSession(user: AuthUser, id: string): Promise<ClassroomLiveSession> {
    await this.managed(user, id);
    return this.repository.endLiveSession(id);
  }

  /** Giáo viên cấp hoặc thu hồi quyền cùng sửa code (Google Docs mode) cho học sinh trong lớp. */
  async updateLiveSessionPermissions(
    user: AuthUser,
    id: string,
    editorUserIds: string[],
  ): Promise<ClassroomLiveSession> {
    await this.managed(user, id);
    return this.repository.updateLiveSessionPermissions(id, [...new Set(editorUserIds)]);
  }

  /** Lưu snapshot mã nguồn & CRDT state (chỉ giáo viên hoặc học sinh đã được cấp quyền sửa). */
  async saveLiveSessionState(
    user: AuthUser,
    id: string,
    input: ClassroomLiveSessionStateInput,
  ): Promise<ClassroomLiveSession> {
    const classroom = await this.activeAccess(user, id);
    const session = await this.repository.getLiveSession(id);
    if (session.status !== 'active') {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'Live session is not active');
    }
    if (!this.canManage(user, classroom) && !session.editorUserIds.includes(user.id)) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Insufficient permissions');
    }
    return this.repository.saveLiveSessionState(id, input);
  }

  /** Chạy thử mã nguồn Python trong phòng Live IDE và lưu kết quả đầu ra cho cả lớp xem. */
  async runLiveSession(
    user: AuthUser,
    id: string,
    input: ClassroomLiveSessionRunInput,
  ): Promise<ClassroomLiveRunResult> {
    const classroom = await this.activeAccess(user, id);
    const session = await this.repository.getLiveSession(id);
    if (session.status !== 'active') {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'Live session is not active');
    }
    if (!this.canManage(user, classroom) && !session.editorUserIds.includes(user.id)) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Insufficient permissions');
    }
    const free = await this.runner.runFreeform({ code: input.code, customInput: input.customInput });
    const result: ClassroomLiveRunResult = {
      stdout: free.stdout,
      error: free.error,
      durationMs: free.durationMs,
      customInput: input.customInput,
      ranBy: accountName(user.email),
      ranAt: new Date().toISOString(),
    };
    await this.repository.saveLiveSessionRunResult(id, result);
    return result;
  }

  /** Đọc bản nháp code của một học sinh; học sinh chỉ đọc được bản của chính mình. */
  async problemDraft(user: AuthUser, id: string, problemId: string, userId: string): Promise<ClassroomProblemDraft | null> {
    await this.draftAccess(user, id, problemId, userId);
    return this.repository.findProblemDraft(id, problemId, userId);
  }

  /** Lưu bản nháp code; giáo viên chỉ được ghi thay cho học sinh đang active trong lớp. */
  async saveProblemDraft(
    user: AuthUser,
    id: string,
    problemId: string,
    userId: string,
    input: ClassroomProblemDraftSave,
  ): Promise<ClassroomProblemDraft> {
    await this.draftAccess(user, id, problemId, userId);
    return this.repository.upsertProblemDraft(id, problemId, userId, input);
  }

  /** Giáo viên xem bản nháp (không kèm CRDT state) của các học sinh active cho nhiều bài. */
  async listProblemDrafts(user: AuthUser, id: string, problemIds: string[]): Promise<ClassroomProblemDraft[]> {
    await this.managed(user, id);
    await this.assertProblemsInClassroom(id, problemIds);
    return this.repository.listProblemDrafts(id, problemIds);
  }

  private async assertProblemsInClassroom(id: string, problemIds: string[]): Promise<void> {
    if (!await this.repository.problemsBelongToClassroom(id, [...new Set(problemIds)])) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Problem not found');
    }
  }

  /** Quyền truy cập bản nháp: chủ bản nháp, hoặc người quản lý lớp với học sinh active. Từ chối đều trả 404. */
  private async draftAccess(user: AuthUser, id: string, problemId: string, userId: string): Promise<void> {
    const classroom = await this.activeAccess(user, id);
    await this.assertProblemsInClassroom(id, [problemId]);
    if (userId === user.id) return;
    if (!this.canManage(user, classroom) || await this.repository.memberStatus(id, userId) !== 'active') {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Classroom not found');
    }
  }

  private sanitizePracticeSet(
    set: ClassroomPracticeRecord,
    includeAnswers: boolean,
    lastSubmission: ClassroomPracticeSubmissionSnapshot | null = null,
  ): ClassroomPracticeSet {
    const base: ClassroomPracticeSet = {
      ...set,
      myStatus: lastSubmission ? 'submitted' : 'not_started',
      attemptCount: lastSubmission?.attemptCount ?? 0,
      lastSubmission,
    };
    if (includeAnswers) return base;
    return {
      ...base,
      questions: set.questions.map((question) => {
        if (question.type !== 'mcq') return question;
        return {
          id: question.id,
          type: question.type,
          promptMd: question.promptMd,
          options: question.options,
          points: question.points,
        };
      }),
    };
  }

  private async checkPracticeProblemIds(classroomId: string, input: ClassroomPracticeInput): Promise<void> {
    const referencedIds = [
      ...input.problemIds,
      ...input.questions.flatMap((q) => (q.type === 'essay' && q.sourceProblemId ? [q.sourceProblemId] : [])),
    ];
    const uniqueIds = [...new Set(referencedIds)];
    if (uniqueIds.length === 0) return;
    if (!await this.repository.problemsBelongToClassroom(classroomId, uniqueIds)) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Practice set problems must be published in this classroom');
    }
  }

  private async activeAccess(user: AuthUser, id: string): Promise<ClassroomRecord> {
    const classroom = await this.repository.find(id);
    if (!classroom) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Classroom not found');
    if (this.canManage(user, classroom)) return classroom;
    const status = await this.repository.memberStatus(id, user.id);
    if (status !== 'active') throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Classroom not found');
    return classroom;
  }

  private async managed(user: AuthUser, id: string): Promise<ClassroomRecord> {
    const classroom = await this.repository.find(id);
    if (!classroom || !this.canManage(user, classroom)) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Classroom not found');
    return classroom;
  }
}
