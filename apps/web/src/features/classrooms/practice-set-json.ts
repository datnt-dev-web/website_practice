/**
 * Tiện ích phân tích, kiểm tra hợp lệ và xuất tệp JSON cho đề luyện tập của lớp học.
 */

import {
  classroomPracticeInputSchema,
  type ClassroomPracticeInput,
  type PracticeQuestion,
} from '@starter/shared';

/** Phân tích chuỗi JSON đề luyện tập, làm sạch các liên kết bài không thuộc lớp và cấp ID câu hỏi mới. */
export function parsePracticeSetImportJson(
  rawText: string,
  allowedProblemIds?: ReadonlySet<string>,
): ClassroomPracticeInput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Tệp JSON không hợp lệ hoặc bị lỗi cú pháp.');
  }

  const result = classroomPracticeInputSchema.safeParse(parsed);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const path = firstIssue?.path.length ? ` (${firstIssue.path.join('.')})` : '';
    throw new Error(`Dữ liệu đề không đúng định dạng${path}: ${firstIssue?.message ?? 'không hợp lệ'}.`);
  }

  const questions: PracticeQuestion[] = result.data.questions.map((question) => {
    const freshId = crypto.randomUUID();
    if (question.type === 'mcq') {
      return { ...question, id: freshId };
    }
    const sourceProblemId =
      question.sourceProblemId && (!allowedProblemIds || allowedProblemIds.has(question.sourceProblemId))
        ? question.sourceProblemId
        : null;
    return { ...question, id: freshId, sourceProblemId };
  });

  const linkedProblemIds = questions
    .filter((question): question is Extract<PracticeQuestion, { type: 'essay' }> => question.type === 'essay' && Boolean(question.sourceProblemId))
    .map((question) => question.sourceProblemId as string);

  const allowedLegacyIds = result.data.problemIds.filter(
    (id) => !allowedProblemIds || allowedProblemIds.has(id),
  );

  return {
    ...result.data,
    problemIds: questions.length > 0 ? [...new Set(linkedProblemIds)] : [...new Set(allowedLegacyIds)],
    questions,
  };
}

/** Chuyển cấu hình đề luyện tập hiện tại thành chuỗi JSON UTF-8 dễ đọc để lưu hoặc chia sẻ. */
export function serializePracticeSetExportJson(input: ClassroomPracticeInput): string {
  return JSON.stringify(input, null, 2);
}
