import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { ClassroomProblemDraft } from '@starter/shared';
import { apiRequest } from '../../services/api';
import { uint8ToBase64 } from '../classrooms/yjs-monaco-binding';
import { DRAFT_AUTOSAVE_DELAY_MS } from './live-room';
import { OWN_STUDENT_ROOM, useProblemLiveDoc } from './use-problem-live-doc';

type Handler = (event: { payload?: unknown }) => void;

/** Kênh Supabase giả: ghi lại handler, lệnh subscribe và các gói đã gửi. */
const fakeChannel = {
  handlers: new Map<string, Handler>(),
  subscribed: false,
  on(_type: string, filter: { event: string }, handler: Handler) {
    fakeChannel.handlers.set(filter.event, handler);
    return fakeChannel;
  },
  subscribe(cb: (status: string) => void) {
    fakeChannel.subscribed = true;
    cb('SUBSCRIBED');
    return fakeChannel;
  },
  send: vi.fn(async () => 'ok'),
  track: vi.fn(async () => 'ok'),
  presenceState: () => ({}),
};

vi.mock('../../services/api', () => ({ apiRequest: vi.fn() }));
vi.mock('../../lib/supabase/browser', () => ({
  getSupabaseBrowser: () => ({ channel: () => fakeChannel, removeChannel: vi.fn() }),
}));

const apiRequestMock = vi.mocked(apiRequest);
const DRAFT_PATH = '/classrooms/c1/problems/p1/drafts/s1';
const STARTER = 'def solve():\n    pass\n';

let resolveDraft: (draft: ClassroomProblemDraft | null) => void = () => undefined;

function makeDraft(partial: Partial<ClassroomProblemDraft>): ClassroomProblemDraft {
  return {
    classroomId: 'c1',
    problemId: 'p1',
    userId: 's1',
    email: 's1@example.com',
    code: '',
    yjsState: null,
    updatedAt: '2026-12-13T00:00:00.000Z',
    ...partial,
  };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () =>
      useProblemLiveDoc({
        classroomId: 'c1',
        problemId: 'p1',
        slug: 'sum',
        starterCode: STARTER,
        problemOwnerId: 't1',
        studentId: OWN_STUDENT_ROOM,
        enabled: true,
      }),
    { wrapper },
  );
}

function putCalls() {
  return apiRequestMock.mock.calls.filter(([path, init]) => path === DRAFT_PATH && init?.method === 'PUT');
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('useProblemLiveDoc với bản nháp server', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    fakeChannel.handlers.clear();
    fakeChannel.subscribed = false;
    fakeChannel.send.mockClear();
    apiRequestMock.mockReset();
    apiRequestMock.mockImplementation(async (path, init) => {
      if (path === '/auth/me') {
        return { success: true, data: { id: 's1', email: 's1@example.com', role: 'student', roles: ['student'] } };
      }
      if (path === '/classrooms/c1') return { success: true, data: { ownerId: 't1', memberStatus: 'active' } };
      if (path === DRAFT_PATH && init?.method === 'PUT') return { success: true, data: makeDraft({}) };
      if (path === DRAFT_PATH) {
        return new Promise((resolve) => {
          resolveDraft = (draft) => resolve({ success: true, data: draft });
        });
      }
      throw new Error(`unexpected ${path}`);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('chưa sẵn sàng và chưa vào kênh khi bản nháp chưa về; sau đó nạp yjsState rồi mới subscribe', async () => {
    const source = new Y.Doc();
    source.getText('code').insert(0, 'print("saved")');
    const yjsState = uint8ToBase64(Y.encodeStateAsUpdate(source));

    const { result } = setup();
    await advance(0);
    expect(result.current.canEdit).toBe(true);
    expect(result.current.ready).toBe(false);
    expect(fakeChannel.subscribed).toBe(false);

    resolveDraft(makeDraft({ code: 'print("saved")', yjsState }));
    await advance(0);
    expect(result.current.ready).toBe(true);
    expect(result.current.codeText).toBe('print("saved")');
    expect(fakeChannel.subscribed).toBe(true);
    // Yêu cầu đồng bộ gửi vector trạng thái của doc đã nạp bản nháp.
    expect(fakeChannel.send).toHaveBeenCalledWith(expect.objectContaining({ event: 'yjs-sync-req' }));
  });

  it('bản nháp chỉ có code (yjsState null) thì nạp code, không dùng code mẫu', async () => {
    const { result } = setup();
    await advance(0);
    resolveDraft(makeDraft({ code: 'x = 1' }));
    await advance(0);
    expect(result.current.codeText).toBe('x = 1');
  });

  it('chưa có bản nháp: di trú bài trong localStorage của chính học sinh, xóa key và tự lưu lên server', async () => {
    window.localStorage.setItem('problem-draft:sum', 'print("legacy")');
    const { result } = setup();
    await advance(0);
    resolveDraft(null);
    await advance(0);
    expect(result.current.codeText).toBe('print("legacy")');
    expect(window.localStorage.getItem('problem-draft:sum')).toBeNull();

    await advance(DRAFT_AUTOSAVE_DELAY_MS);
    expect(putCalls()).toHaveLength(1);
    expect(JSON.parse(String(putCalls()[0]![1]?.body)).code).toBe('print("legacy")');
  });

  it('chưa có bản nháp và không có bài cũ thì dùng code mẫu, không lưu gì', async () => {
    const { result } = setup();
    await advance(0);
    resolveDraft(null);
    await advance(DRAFT_AUTOSAVE_DELAY_MS * 2);
    expect(result.current.codeText).toBe(STARTER);
    expect(putCalls()).toHaveLength(0);
  });

  it('sửa cục bộ thì tự lưu; cập nhật từ xa không kích hoạt lưu', async () => {
    const { result } = setup();
    await advance(0);
    resolveDraft(null);
    await advance(0);

    const remote = new Y.Doc();
    remote.getText('code').insert(0, '# GV');
    act(() => {
      fakeChannel.handlers.get('yjs-update')?.({
        payload: { senderId: 't1', senderTabId: 'other', update: uint8ToBase64(Y.encodeStateAsUpdate(remote)) },
      });
    });
    expect(result.current.codeText).toContain('# GV');
    await advance(DRAFT_AUTOSAVE_DELAY_MS * 2);
    expect(putCalls()).toHaveLength(0);

    act(() => result.current.setCode('print(2)'));
    await advance(DRAFT_AUTOSAVE_DELAY_MS);
    expect(putCalls()).toHaveLength(1);
    expect(JSON.parse(String(putCalls()[0]![1]?.body)).code).toBe('print(2)');
  });
});
