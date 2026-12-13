/**
 * Phòng live của IDE bài tập trong lớp: mỗi bài một phòng chung, mọi người mở bài trong lớp cùng sửa realtime.
 */

/** Độ trễ gom các lần gõ trước khi lưu bản nháp lên server. */
export const DRAFT_AUTOSAVE_DELAY_MS = 1500;

/** Tên kênh Supabase Realtime của phòng chung cho một bài trong lớp. */
export function liveRoomChannel(classroomId: string, problemId: string): string {
  return `classroom-problem-live:${classroomId}:${problemId}`;
}
