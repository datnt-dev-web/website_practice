'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  PROBLEM_DRAFT_MAX_STATE_LENGTH,
  type ClassroomProblemDraft,
  type ClassroomProblemDraftSave,
} from '@starter/shared';
import { apiRequest } from '../../services/api';
import { DRAFT_AUTOSAVE_DELAY_MS } from './live-room';

export const DRAFT_SAVE_ERROR_MESSAGE = 'Không lưu được bản nháp, hãy sao chép code để tránh mất bài.';
export const DRAFT_LOAD_ERROR_MESSAGE = 'Không tải được bản nháp. Bấm Thử lại.';

type PendingSave = { path: string; body: ClassroomProblemDraftSave };

/**
 * Nạp bản nháp server của một học sinh và tự lưu (debounce) các thay đổi lên server.
 * `initialDraft`: `undefined` khi đang tải hoặc chưa bật, `null` khi chưa có bản nháp.
 */
export function useProblemDraftSync({
  classroomId,
  problemId,
  studentId,
  enabled,
}: {
  classroomId?: string | undefined;
  problemId?: string | undefined;
  studentId?: string | undefined;
  enabled: boolean;
}) {
  const draftPath =
    enabled && classroomId && problemId && studentId
      ? `/classrooms/${classroomId}/problems/${problemId}/drafts/${studentId}`
      : null;

  const draftQuery = useQuery({
    queryKey: ['classroom-problem-draft', classroomId, problemId, studentId],
    enabled: Boolean(draftPath),
    queryFn: () => apiRequest<ClassroomProblemDraft | null>(draftPath!),
    // Bản nháp chỉ dùng để khởi tạo Y.Doc một lần: không giữ cache (mở lại phòng phải lấy bản mới nhất,
    // tránh khởi tạo từ bản cũ rồi lưu đè) và không tự tải lại giữa chừng.
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const initialDraft: ClassroomProblemDraft | null | undefined =
    draftPath && draftQuery.isSuccess ? (draftQuery.data.data ?? null) : undefined;
  const { refetch } = draftQuery;
  // Không tải được thì không seed code mẫu (có thể lưu đè bản nháp thật); để người dùng bấm thử lại.
  const retryLoad = useCallback(() => {
    void refetch();
  }, [refetch]);

  // Ghi nhớ phòng bị lỗi lưu để lỗi của phòng cũ không hiện sang phòng mới.
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const pendingRef = useRef<PendingSave | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const send = useCallback((save: PendingSave) => {
    // Gửi nối tiếp để một lần lưu cũ không tới server sau và ghi đè lần lưu mới hơn.
    queueRef.current = queueRef.current.then(() =>
      apiRequest<ClassroomProblemDraft>(save.path, { method: 'PUT', body: JSON.stringify(save.body) }).then(
        () => setFailedPath((current) => (current === save.path ? null : current)),
        () => setFailedPath(save.path),
      ),
    );
  }, []);

  const flush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) send(pending);
  }, [send]);

  const scheduleSave = useCallback(
    (code: string, yjsState: string) => {
      if (!draftPath) return;
      // Trạng thái Yjs quá giới hạn thì chỉ lưu code; lần nạp sau sẽ dựng lại từ code.
      pendingRef.current = {
        path: draftPath,
        body: { code, yjsState: yjsState.length > PROBLEM_DRAFT_MAX_STATE_LENGTH ? null : yjsState },
      };
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, DRAFT_AUTOSAVE_DELAY_MS);
    },
    [draftPath, flush],
  );

  // Đổi phòng hoặc unmount: gửi ngay bản đang chờ vào đúng phòng cũ (đường dẫn đã chốt lúc hẹn lưu) và hủy hẹn giờ.
  useEffect(() => flush, [draftPath, flush]);

  return {
    initialDraft,
    loadError: draftPath && draftQuery.isError ? DRAFT_LOAD_ERROR_MESSAGE : null,
    retryLoad,
    scheduleSave,
    saveError: draftPath && failedPath === draftPath ? DRAFT_SAVE_ERROR_MESSAGE : null,
  };
}
