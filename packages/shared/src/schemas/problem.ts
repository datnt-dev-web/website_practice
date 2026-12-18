import { z } from 'zod';

const slug = z.string().trim().min(3).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const solutionStoragePath = z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}-[a-zA-Z0-9._-]+$/);

export const SOLUTION_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const SOLUTION_MIME_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
} as const;

export const problemSolutionSchema = z.discriminatedUnion('format', [
  z.object({
    format: z.literal('markdown'),
    fileName: z.string().trim().min(1).max(160),
    contentMd: z.string().min(1).max(100_000),
  }),
  z.object({
    format: z.enum(['pdf', 'docx', 'doc']),
    fileName: z.string().trim().min(1).max(160),
    mimeType: z.enum([SOLUTION_MIME_TYPES.pdf, SOLUTION_MIME_TYPES.docx, SOLUTION_MIME_TYPES.doc]),
    sizeBytes: z.number().int().min(1).max(SOLUTION_MAX_FILE_BYTES),
    storagePath: solutionStoragePath,
  }),
]);

export const problemTestSchema = z.object({
  visibility: z.enum(['sample', 'hidden']),
  input: z.string().max(20_000),
  expected: z.string().max(20_000),
  weight: z.number().int().min(1).max(100).default(1),
});

export const problemCodeRuleSchema = z.enum(['no_sort', 'no_break', 'no_index', 'require_def']);

export const problemDraftSchema = z.object({
  slug,
  title: z.string().trim().min(3).max(160),
  contentMd: z.string().min(1).max(100_000),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  topic: z.string().trim().min(1).max(80),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  language: z.literal('python'),
  visibility: z.enum(['public', 'unlisted', 'classroom']),
  classroomId: z.uuid().nullable().default(null),
  classroomIds: z.array(z.uuid()).max(50).default([]),
  classroomTopicIds: z.record(z.uuid(), z.uuid().nullable()).optional(),
  judgeMode: z.enum(['stdin', 'function']),
  codeRules: z.array(problemCodeRuleSchema).max(10).default([]),
  starterCode: z.string().max(30_000).default(''),
  referenceCode: z.string().max(30_000).default(''),
  teacherSolution: problemSolutionSchema.nullable().default(null),
  tests: z.array(problemTestSchema).max(30).default([]),
}).superRefine((value, context) => {
  const hasAssignedClass = Boolean(value.classroomId) || value.classroomIds.length > 0;
  if (value.visibility === 'classroom' && !hasAssignedClass) {
    context.addIssue({ code: 'custom', path: ['classroomId'], message: 'Choose a classroom for private content' });
  }
  if (value.visibility !== 'classroom' && hasAssignedClass) {
    context.addIssue({ code: 'custom', path: ['classroomId'], message: 'Classroom is only allowed for private content' });
  }
});

/** Chuẩn hóa danh sách ID lớp được gán cho bài tập từ cả trường cũ và mới. */
export function resolveProblemClassroomIds(input: { visibility: string; classroomId?: string | null; classroomIds?: string[] }): string[] {
  if (input.visibility !== 'classroom') return [];
  const merged = [...(input.classroomIds ?? []), ...(input.classroomId ? [input.classroomId] : [])];
  return [...new Set(merged)];
}

export const problemSaveSchema = z.object({
  expectedVersion: z.number().int().positive(),
  draft: problemDraftSchema,
});

export const problemSortBySchema = z.enum([
  'order_asc',
  'order_desc',
  'updated_desc',
  'difficulty_asc',
  'difficulty_desc',
]);

export const problemListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  topic: z.string().trim().max(80).optional(),
  topicId: z.union([z.uuid(), z.literal('unassigned')]).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  sortBy: problemSortBySchema.optional(),
  classroomId: z.uuid().optional(),
  mine: z.enum(['true', 'false']).optional(),
  unassignedClassroom: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});

export const problemRunInputSchema = z.object({
  code: z.string().min(1).max(30_000),
  customInput: z.string().max(10_000).default(''),
});

export const problemHintInputSchema = z.object({
  code: z.string().max(30_000).default(''),
  errorMessage: z.string().max(2000).optional(),
  actualOutput: z.string().max(4000).optional(),
  expectedOutput: z.string().max(4000).optional(),
});

export type ProblemCodeRule = z.infer<typeof problemCodeRuleSchema>;
export type ProblemSolution = z.infer<typeof problemSolutionSchema>;
export type ProblemDraft = z.infer<typeof problemDraftSchema>;
export type ProblemSortBy = z.infer<typeof problemSortBySchema>;
export type ProblemListQuery = z.infer<typeof problemListQuerySchema>;
export type ProblemRunInput = z.infer<typeof problemRunInputSchema>;
export type ProblemHintInput = z.infer<typeof problemHintInputSchema>;
export type ProblemHintResult = {
  summary: string;
  hints: string[];
  diagnosticType: 'syntax' | 'runtime' | 'ast_rule' | 'logic' | 'starter';
};
export type ProblemFreeformRunResult = {
  executed: boolean;
  stdout: string;
  error: string | null;
  durationMs: number;
};
export type ProblemSubmissionStatus = 'passed' | 'partial' | 'failed' | 'error';
export type ProblemAttemptStatus = 'not_started' | 'attempted' | 'passed';
export type ProblemRunCase = {
  index: number;
  visibility: 'sample' | 'hidden';
  passed: boolean;
  input?: string;
  expected?: string;
  actual?: string;
  stdout?: string;
  error?: string | null;
  durationMs: number;
  weight: number;
};
export type ProblemRunResult = {
  status: ProblemSubmissionStatus;
  passedCount: number;
  totalCount: number;
  score: number;
  maxScore: number;
  durationMs: number;
  compileError?: string | null;
  cases: ProblemRunCase[];
};
export type ProblemSubmissionSummary = {
  id: string;
  problemId: string;
  status: ProblemSubmissionStatus;
  passedCount: number;
  totalCount: number;
  score: number;
  maxScore: number;
  durationMs: number;
  createdAt: string;
};
export type ProblemSubmitResult = {
  submission: ProblemSubmissionSummary;
  run: ProblemRunResult;
};
export type ProblemSummary = {
  id: string;
  slug: string;
  title: string;
  difficulty: ProblemDraft['difficulty'];
  topic: string;
  tags: string[];
  status: 'draft' | 'published' | 'archived';
  visibility: ProblemDraft['visibility'];
  ownerId: string;
  currentVersion: number;
  publishedVersion: number | null;
  myStatus?: ProblemAttemptStatus;
  classroomTopicId?: string | null;
  classroomTopicName?: string | null;
  updatedAt: string;
};
export type ProblemDetail = ProblemSummary & {
  contentMd: string;
  language: 'python';
  judgeMode: ProblemDraft['judgeMode'];
  codeRules?: ProblemCodeRule[];
  starterCode: string;
  tests: Pick<ProblemDraft['tests'][number], 'visibility' | 'input' | 'expected' | 'weight'>[];
  editable: boolean;
  referenceCode?: string;
  teacherSolution?: ProblemSolution | null;
  classroomId?: string | null;
  classroomIds?: string[];
  classroomTopicIds?: Record<string, string | null>;
};
export type ProblemPage = { items: ProblemSummary[]; total: number; page: number; pageSize: number };
