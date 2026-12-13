/**
 * Phòng live của IDE bài tập trong lớp: mỗi học sinh một phòng riêng, học sinh và giáo viên cùng sửa.
 */

/** Độ trễ gom các lần gõ trước khi lưu bản nháp lên server. */
export const DRAFT_AUTOSAVE_DELAY_MS = 1500;

/** Tên kênh Supabase Realtime cho phòng của một học sinh; tách kênh để code các học sinh không trộn vào nhau. */
export function liveRoomChannel(classroomId: string, problemId: string, studentId: string): string {
  return `classroom-problem-live:${classroomId}:${problemId}:student:${studentId}`;
}

/**
 * Người gửi có được ghi vào phòng của học sinh không. Kênh realtime công khai nên client phải tự kiểm tra
 * người gửi bằng hàm này trước khi áp dụng cập nhật.
 */
export function canWriteLiveRoom(studentId: string, senderId: string, teacherIds: ReadonlySet<string>): boolean {
  return senderId === studentId || teacherIds.has(senderId);
}
