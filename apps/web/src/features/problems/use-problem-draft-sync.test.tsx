import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROBLEM_DRAFT_MAX_STATE_LENGTH, type ClassroomProblemDraft } from '@starter/shared';
import { apiRequest } from '../../services/api';
import { DRAFT_AUTOSAVE_DELAY_MS } from './live-room';
import { useProblemDraftSync } from './use-problem-draft-sync';

vi.mock('../../services/api', () => ({ apiRequest: vi.fn() }));

const apiRequestMock = vi.mocked(apiRequest);
const SAVE_ERROR = 'Không lưu được bản nháp, hãy sao chép code để tránh mất bài.';
const DRAFT_PATH = '/classrooms/c1/problems/p1/drafts/s1';

type Props = { classroomId?: string; problemId?: string; studentId?: string; enabled: boolean };

function setup(initialProps: Props = { classroomId: 'c1', problemId: 'p1', studentId: 's1', enabled: true }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook((props: Props) => useProblemDraftSync(props), { initialProps, wrapper });
}

/** Các lần gọi PUT (lưu bản nháp), bỏ qua lần GET nạp bản nháp. */
function putCalls() {
  return apiRequestMock.mock.calls.filter(([, init]) => init?.method === 'PUT');
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('useProblemDraftSync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    apiRequestMock.mockReset();
    apiRequestMock.mockImplementation(async (_path, init) =>
      init?.method === 'PUT' ? { success: true, data: {} } : { success: true, data: null },
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gom nhiều lần gọi trong thời gian chờ thành một lần PUT với code cuối', async () => {
    const { result } = setup();
    act(() => result.current.scheduleSave('a', 's-a'));
    await advance(500);
    act(() => result.current.scheduleSave('ab', 's-ab'));
    await advance(500);
    act(() => result.current.scheduleSave('abc', 's-abc'));

    await advance(DRAFT_AUTOSAVE_DELAY_MS - 1);
    expect(putCalls()).toHaveLength(0);

    await advance(1);
    expect(putCalls()).toHaveLength(1);
    const [path, init] = putCalls()[0]!;
    expect(path).toBe(DRAFT_PATH);
    expect(JSON.parse(String(init?.body))).toEqual({ code: 'abc', yjsState: 's-abc' });
  });

  it('báo saveError khi lưu thất bại và xóa lỗi sau lần lưu thành công', async () => {
    let failPut = true;
    apiRequestMock.mockImplementation(async (_path, init) => {
      if (init?.method !== 'PUT') return { success: true, data: null };
      if (failPut) throw new Error('500');
      return { success: true, data: {} };
    });
    const { result } = setup();
    act(() => result.current.scheduleSave('x', 's-x'));
    await advance(DRAFT_AUTOSAVE_DELAY_MS);
    expect(result.current.saveError).toBe(SAVE_ERROR);

    failPut = false;
    act(() => result.current.scheduleSave('xy', 's-xy'));
    await advance(DRAFT_AUTOSAVE_DELAY_MS);
    expect(result.current.saveError).toBeNull();
  });

  it('gửi yjsState null khi trạng thái mã hóa vượt giới hạn', async () => {
    const { result } = setup();
    act(() => result.current.scheduleSave('big', 'x'.repeat(PROBLEM_DRAFT_MAX_STATE_LENGTH + 1)));
    await advance(DRAFT_AUTOSAVE_DELAY_MS);
    const [, init] = putCalls()[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({ code: 'big', yjsState: null });
  });

  it('không gọi API khi enabled = false', async () => {
    const { result } = setup({ classroomId: 'c1', problemId: 'p1', studentId: 's1', enabled: false });
    act(() => result.current.scheduleSave('x', 's-x'));
    await advance(DRAFT_AUTOSAVE_DELAY_MS * 2);
    expect(apiRequestMock).not.toHaveBeenCalled();
    expect(result.current.initialDraft).toBeUndefined();
  });

  it('trả initialDraft undefined khi đang tải rồi bản nháp từ server', async () => {
    const draft: ClassroomProblemDraft = {
      classroomId: 'c1',
      problemId: 'p1',
      userId: 's1',
      email: 's1@example.com',
      code: 'print(1)',
      yjsState: null,
      updatedAt: '2026-12-13T00:00:00.000Z',
    };
    apiRequestMock.mockImplementation(async () => ({ success: true, data: draft }));
    const { result } = setup();
    expect(result.current.initialDraft).toBeUndefined();
    await advance(0);
    expect(result.current.initialDraft).toEqual(draft);
    expect(apiRequestMock).toHaveBeenCalledWith(DRAFT_PATH);
  });

  it('trả initialDraft null khi chưa có bản nháp', async () => {
    const { result } = setup();
    await advance(0);
    expect(result.current.initialDraft).toBeNull();
  });

  it('báo loadError khi không tải được bản nháp và retryLoad tải lại được', async () => {
    let failGet = true;
    apiRequestMock.mockImplementation(async (_path, init) => {
      if (init?.method === 'PUT') return { success: true, data: {} };
      if (failGet) throw new Error('500');
      return { success: true, data: null };
    });
    const { result } = setup();
    await advance(0);
    expect(result.current.loadError).toBe('Không tải được bản nháp. Bấm Thử lại.');
    expect(result.current.initialDraft).toBeUndefined();

    failGet = false;
    act(() => result.current.retryLoad());
    await advance(0);
    expect(result.current.loadError).toBeNull();
    expect(result.current.initialDraft).toBeNull();
  });

  it('khi đổi phòng thì lưu ngay bản đang chờ vào phòng cũ, không lưu nhầm phòng mới', async () => {
    const { result, rerender } = setup();
    act(() => result.current.scheduleSave('old', 's-old'));
    rerender({ classroomId: 'c1', problemId: 'p1', studentId: 's2', enabled: true });
    await advance(0);
    expect(putCalls()).toHaveLength(1);
    expect(putCalls()[0]![0]).toBe(DRAFT_PATH);

    await advance(DRAFT_AUTOSAVE_DELAY_MS * 2);
    expect(putCalls()).toHaveLength(1);
  });

  it('khi unmount thì lưu ngay bản đang chờ và không còn hẹn giờ nào', async () => {
    const { result, unmount } = setup();
    act(() => result.current.scheduleSave('bye', 's-bye'));
    unmount();
    await advance(0);
    expect(putCalls()).toHaveLength(1);
    expect(JSON.parse(String(putCalls()[0]![1]?.body))).toEqual({ code: 'bye', yjsState: 's-bye' });

    await advance(DRAFT_AUTOSAVE_DELAY_MS * 2);
    expect(putCalls()).toHaveLength(1);
  });

  it('không hiện lỗi của phòng cũ ở phòng mới', async () => {
    apiRequestMock.mockImplementation(async (_path, init) => {
      if (init?.method === 'PUT') throw new Error('500');
      return { success: true, data: null };
    });
    const { result, rerender } = setup();
    act(() => result.current.scheduleSave('old', 's-old'));
    rerender({ classroomId: 'c1', problemId: 'p1', studentId: 's2', enabled: true });
    await advance(0);
    expect(result.current.saveError).toBeNull();
  });
});
