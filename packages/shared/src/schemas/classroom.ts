import { z } from 'zod';
import { problemSolutionSchema, type ProblemSolution } from './problem.js';

export const classroomInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  classCode: z.string().trim().min(1).max(32),
  schoolYear: z.string().trim().min(4).max(20),
  description: z.string().trim().max(2000).nullable().optional(),
  joinPolicy: z.enum(['open', 'approval']).default('open'),
});

export const classroomUpdateSchema = classroomInputSchema.partial().extend({
  status: z.enum(['active', 'archived']).optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one field');

export const classroomJoinSchema = z.object({ joinCode: z.string().trim().max(64) });

export const classroomSchema = classroomInputSchema.extend({
  id: z.uuid(),
  ownerId: z.uuid(),
  status: z.enum(['active', 'archived']),
  memberStatus: z.enum(['owner', 'pending', 'active']).optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const classroomFileInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  file: problemSolutionSchema,
});

export const practiceMcqQuestionSchema = z.object({
  id: z.uuid(),
  type: z.literal('mcq'),
  promptMd: z.string().trim().min(1).max(20_000),
  options: z.array(z.string().trim().min(1).max(1000)).min(2).max(6),
  correctIndex: z.number().int().min(0).max(5),
  explanation: z.string().trim().max(2000).default(''),
  points: z.number().int().min(1).max(100).default(1),
}).refine((q) => q.correctIndex < q.options.length, 'Correct option index is out of range');

export const practiceEssayQuestionSchema = z.object({
  id: z.uuid(),
  type: z.literal('essay'),
  title: z.string().trim().min(1).max(160),
  promptMd: z.string().trim().min(1).max(50_000),
  starterCode: z.string().max(30_000).default(''),
  points: z.number().int().min(1).max(100).default(2),
  sourceProblemId: z.uuid().nullable().default(null),
});

export const practiceQuestionSchema = z.discriminatedUnion('type', [
  practiceMcqQuestionSchema,
  practiceEssayQuestionSchema,
]);

export const classroomPracticeInputSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).default(''),
  durationMinutes: z.number().int().min(5).max(240).default(45),
  status: z.enum(['open', 'closed']).default('open'),
  dueAt: z.iso.datetime({ offset: true }).nullable().default(null),
  maxAttempts: z.number().int().min(1).max(20).nullable().default(null),
  problemIds: z.array(z.uuid()).max(30).default([]),
  questions: z.array(practiceQuestionSchema).max(60).default([]),
}).refine((value) => value.questions.length > 0 || value.problemIds.length > 0, 'Add at least one question');

export const classroomPracticeSubmitSchema = z.object({
  answers: z.record(z.string(), z.number().int().min(0).max(5)).default({}),
  essayCodes: z.record(z.string(), z.string().max(30_000)).default({}),
});

export const classroomPracticeEssayRunSchema = z.object({
  questionId: z.string().min(1).max(100),
  code: z.string().min(1).max(30_000),
  customInput: z.string().max(10_000).default(''),
});

export const classroomPracticeTeacherGradeSchema = z.object({
  teacherScore: z.number().int().min(0).max(1000).nullable(),
  teacherFeedback: z.string().trim().max(2000).default(''),
});

/** Dữ liệu tạo hoặc đổi tên chủ đề bài tập của một lớp học. */
export const classroomTopicInputSchema = z.object({
  name: z.string().trim().min(1, 'Vui lòng nhập tên chủ đề').max(80, 'Tên chủ đề tối đa 80 ký tự'),
});

/** Gán hoặc chuyển một bài tập vào chủ đề của lớp học. */
export const classroomTopicProblemAssignSchema = z.object({
  problemId: z.uuid(),
  topicId: z.uuid().nullable().default(null),
});

/** Lưu trạng thái bộ lọc chủ đề theo người dùng và lớp học trong cơ sở dữ liệu. */
export const classroomTopicFilterInputSchema = z
  .object({
    mode: z.enum(['all', 'topic', 'unassigned']).default('all'),
    topicId: z.uuid().nullable().default(null),
    searchText: z.string().trim().max(80).default(''),
  })
  .refine((value) => value.mode !== 'topic' || Boolean(value.topicId), {
    message: 'Vui lòng chọn chủ đề',
    path: ['topicId'],
  });

/** Bắt đầu hoặc cập nhật phiên code trực tiếp của lớp học. */
export const classroomLiveSessionStartSchema = z.object({
  title: z.string().trim().min(1).max(160).default('Phiên code trực tiếp'),
  problemId: z.uuid().nullable().default(null),
  resetCode: z.boolean().default(false),
  initialCode: z.string().max(100_000).optional(),
});

/** Lưu snapshot mã nguồn và trạng thái CRDT Yjs của phòng code trực tiếp. */
export const classroomLiveSessionStateSchema = z.object({
  code: z.string().max(100_000),
  yjsState: z.string().max(500_000).nullable().default(null),
});

/** Giới hạn độ dài bản nháp code và trạng thái Yjs (base64) của học sinh. */
export const PROBLEM_DRAFT_MAX_CODE_LENGTH = 100_000;
export const PROBLEM_DRAFT_MAX_STATE_LENGTH = 400_000;

/** Lưu bản nháp code của học sinh cho một bài tập trong lớp. */
export const classroomProblemDraftSaveSchema = z.object({
  code: z.string().max(PROBLEM_DRAFT_MAX_CODE_LENGTH),
  yjsState: z.string().max(PROBLEM_DRAFT_MAX_STATE_LENGTH).nullable(),
});

/** Cập nhật danh sách học sinh được giáo viên cấp quyền sửa code trực tiếp. */
export const classroomLiveSessionPermissionsSchema = z.object({
  editorUserIds: z.array(z.uuid()).max(100),
});

/** Chạy thử mã nguồn Python trong phòng code trực tiếp của lớp học. */
export const classroomLiveSessionRunSchema = z.object({
  code: z.string().min(1).max(30_000),
  customInput: z.string().max(10_000).default(''),
});

export type ClassroomInput = z.infer<typeof classroomInputSchema>;
export type ClassroomUpdate = z.infer<typeof classroomUpdateSchema>;
export type Classroom = z.infer<typeof classroomSchema>;
export type ClassroomFileInput = z.infer<typeof classroomFileInputSchema>;
export type ClassroomFileItem = {
  id: string;
  classroomId: string;
  ownerId: string;
  title: string;
  file: ProblemSolution;
  createdAt: string;
  updatedAt: string;
};
export type PracticeMcqQuestion = z.infer<typeof practiceMcqQuestionSchema>;
export type PracticeEssayQuestion = z.infer<typeof practiceEssayQuestionSchema>;
export type PracticeQuestion = z.infer<typeof practiceQuestionSchema>;
export type PracticeQuestionPublic =
  | (Omit<PracticeMcqQuestion, 'correctIndex' | 'explanation'> & { correctIndex?: number; explanation?: string })
  | PracticeEssayQuestion;
export type ClassroomPracticeInput = z.infer<typeof classroomPracticeInputSchema>;
export type ClassroomPracticeProblem = {
  id: string;
  slug: string;
  title: string;
  difficulty: 'easy' | 'medium' | 'hard';
  topic: string;
};
export type ClassroomPracticeSubmissionSnapshot = {
  submissionId?: string;
  submittedAt: string;
  attemptCount?: number;
  score: number;
  maxScore: number;
  correctCount: number;
  totalMcq: number;
  essayPassedCount: number;
  essayTotal: number;
  teacherScore?: number | null;
  teacherFeedback?: string;
  gradedAt?: string | null;
};
export type ClassroomPracticeSet = {
  id: string;
  classroomId: string;
  ownerId: string;
  title: string;
  description: string;
  durationMinutes: number;
  status: 'open' | 'closed';
  dueAt?: string | null;
  maxAttempts?: number | null;
  problemIds: string[];
  problems: ClassroomPracticeProblem[];
  questions: PracticeQuestionPublic[];
  myStatus?: 'not_started' | 'submitted';
  attemptCount?: number;
  lastSubmission?: ClassroomPracticeSubmissionSnapshot | null;
  createdAt: string;
  updatedAt: string;
};
export type ClassroomPracticeMcqResult = {
  questionId: string;
  selectedIndex: number | null;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
  points: number;
};
export type ClassroomPracticeEssayGrade = {
  questionId: string;
  title: string;
  status: 'passed' | 'failed' | 'submitted' | 'error';
  passedCount: number;
  totalCount: number;
  message: string;
};
export type ClassroomPracticeEssayRunResult = {
  questionId: string;
  status: 'executed' | 'error';
  stdout: string;
  error: string | null;
  durationMs: number;
};
export type ClassroomPracticeGradeResult = {
  score: number;
  maxScore: number;
  correctCount: number;
  totalMcq: number;
  essayPassedCount: number;
  essayTotal: number;
  submittedAt: string;
  results: ClassroomPracticeMcqResult[];
  essayResults: ClassroomPracticeEssayGrade[];
};
export type PracticeSubmissionReview = {
  submissionId: string;
  practiceSetId: string;
  submittedAt: string;
  attemptNumber: number;
  score: number;
  maxScore: number;
  correctCount: number;
  totalMcq: number;
  essayPassedCount: number;
  essayTotal: number;
  teacherScore: number | null;
  teacherFeedback: string;
  gradedAt: string | null;
  mcqAnswers: Record<string, number>;
  essayCodes: Record<string, string>;
  results: ClassroomPracticeMcqResult[];
  essayResults: ClassroomPracticeEssayGrade[];
};
export type ClassroomStudentPracticeSubmission = PracticeSubmissionReview & {
  userId: string;
  email: string;
};
export type ClassroomStudentProblemStatus = {
  problemId: string;
  status: 'not_started' | 'attempted' | 'passed';
  passedCount: number;
  totalCount: number;
  score: number;
  maxScore: number;
  submittedAt: string | null;
  latestCode: string | null;
};
export type ClassroomResultsOverview = {
  students: Array<{
    userId: string;
    email: string;
    joinedAt: string | null;
    problemStats: { passed: number; attempted: number; total: number };
    practiceStats: { submitted: number; total: number };
    problemStatuses: Record<string, ClassroomStudentProblemStatus>;
    practiceStatuses: Record<string, ClassroomPracticeSubmissionSnapshot>;
  }>;
  problems: ClassroomPracticeProblem[];
  practiceSets: Array<{
    id: string;
    title: string;
    durationMinutes: number;
    status: 'open' | 'closed';
    dueAt: string | null;
    questionCount: number;
  }>;
};

export type ClassroomTopicInput = z.infer<typeof classroomTopicInputSchema>;
export type ClassroomTopicProblemAssignInput = z.infer<typeof classroomTopicProblemAssignSchema>;
export type ClassroomTopicFilterInput = z.infer<typeof classroomTopicFilterInputSchema>;

export type ClassroomTopic = {
  id: string;
  classroomId: string;
  name: string;
  sortOrder: number;
  problemCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ClassroomTopicOverview = {
  topics: ClassroomTopic[];
  unassignedCount: number;
  totalProblems: number;
};

export type ClassroomTopicFilterState = {
  mode: 'all' | 'topic' | 'unassigned';
  topicId: string | null;
  searchText: string;
};

export type ClassroomLiveSessionStartInput = z.infer<typeof classroomLiveSessionStartSchema>;
export type ClassroomLiveSessionStateInput = z.infer<typeof classroomLiveSessionStateSchema>;
export type ClassroomLiveSessionPermissionsInput = z.infer<typeof classroomLiveSessionPermissionsSchema>;
export type ClassroomLiveSessionRunInput = z.infer<typeof classroomLiveSessionRunSchema>;

export type ClassroomProblemDraftSave = z.infer<typeof classroomProblemDraftSaveSchema>;

export type ClassroomProblemDraft = {
  classroomId: string;
  problemId: string;
  userId: string;
  email: string;
  code: string;
  yjsState: string | null;
  updatedAt: string;
};

export type ClassroomLiveRunResult = {
  stdout: string;
  error: string | null;
  durationMs: number;
  customInput: string;
  ranBy: string;
  ranAt: string;
};

export type ClassroomLiveSession = {
  classroomId: string;
  status: 'active' | 'ended';
  title: string;
  problemId: string | null;
  code: string;
  yjsState: string | null;
  editorUserIds: string[];
  lastRunOutput: ClassroomLiveRunResult | null;
  startedBy: string | null;
  updatedAt: string;
};
