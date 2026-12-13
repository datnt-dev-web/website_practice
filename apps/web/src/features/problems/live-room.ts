/**
 * Phòng live của IDE bài tập trong lớp: mỗi bài một phòng chung, mọi người mở bài trong lớp cùng sửa realtime.
 */

/** Độ trễ gom các lần gõ trước khi lưu bản nháp lên server. */
export const DRAFT_AUTOSAVE_DELAY_MS = 1500;

/**
 * Tên kênh Supabase Realtime của phòng chung cho một bài trong lớp. Khác tên kênh của bản phòng theo học sinh
 * trước đây để tab cũ còn mở trong lúc triển khai không trộn doc seed kiểu cũ vào phòng mới.
 */
export function liveRoomChannel(classroomId: string, problemId: string): string {
  return `classroom-problem-room:${classroomId}:${problemId}`;
}
