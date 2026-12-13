import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { ClassroomProblemDraft } from '@starter/shared';
import { apiRequest } from '../../services/api';
import { applyDeterministicSeed, replaceYText, uint8ToBase64 } from '../classrooms/yjs-monaco-binding';
import { DRAFT_AUTOSAVE_DELAY_MS } from './live-room';
import { loadRoomDoc, OWN_STUDENT_ROOM, useProblemLiveDoc } from './use-problem-live-doc';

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
    ({ starterCode }: { starterCode: string }) =>
      useProblemLiveDoc({
        classroomId: 'c1',
        problemId: 'p1',
        slug: 'sum',
        starterCode,
        problemOwnerId: 't1',
        studentId: OWN_STUDENT_ROOM,
        enabled: true,
      }),
    { wrapper, initialProps: { starterCode: STARTER } },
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

  it('chưa có bản nháp: di trú bài trong localStorage của chính học sinh, giữ key và tự lưu lên server', async () => {
    window.localStorage.setItem('problem-draft:sum', 'print("legacy")');
    const { result } = setup();
    await advance(0);
    resolveDraft(null);
    await advance(0);
    expect(result.current.codeText).toBe('print("legacy")');
    // Trang làm bài ngoài lớp dùng chung key nên không được xóa.
    expect(window.localStorage.getItem('problem-draft:sum')).toBe('print("legacy")');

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

  it('đổi code mẫu khi phòng đang mở thì không dựng lại doc và không đổi nội dung', async () => {
    const { result, rerender } = setup();
    await advance(0);
    resolveDraft(makeDraft({ code: 'x = 1' }));
    await advance(0);
    act(() => result.current.setCode('x = 2'));
    const getCalls = () => apiRequestMock.mock.calls.filter(([path, init]) => path === DRAFT_PATH && !init).length;
    const getsBefore = getCalls();

    rerender({ starterCode: 'def other():\n    pass\n' });
    await advance(0);
    expect(result.current.codeText).toBe('x = 2');
    expect(result.current.getCode()).toBe('x = 2');
    expect(getCalls()).toBe(getsBefore);

    await advance(DRAFT_AUTOSAVE_DELAY_MS);
    const bodies = putCalls().map(([, init]) => JSON.parse(String(init?.body)).code);
    expect(bodies).toEqual(['x = 2']);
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

describe('loadRoomDoc với bản nháp chỉ có code', () => {
  /** Trao đổi trạng thái hai chiều như requestSync giữa hai người trong phòng. */
  function syncBoth(a: Y.Doc, b: Y.Doc) {
    const aToB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
    const bToA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
    Y.applyUpdate(b, aToB, 'remote-sync');
    Y.applyUpdate(a, bToA, 'remote-sync');
  }

  it('cùng một phiên bản bản nháp thì hai người dựng doc giống hệt, hợp nhất không nhân đôi', () => {
    const draft = makeDraft({ code: 'print(2)\n', updatedAt: '2026-12-13T01:00:00.000Z' });
    const a = new Y.Doc();
    const b = new Y.Doc();
    loadRoomDoc(a, draft, STARTER, null);
    loadRoomDoc(b, draft, STARTER, null);
    syncBoth(a, b);
    expect(a.getText('code').toString()).toBe('print(2)\n');
    expect(b.getText('code').toString()).toBe('print(2)\n');
  });

  it('khác phiên bản thì hợp nhất ra cả hai đoạn code nguyên vẹn, không trộn lẫn', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    loadRoomDoc(a, makeDraft({ code: 'print(1)\n', updatedAt: '2026-12-13T01:00:00.000Z' }), STARTER, null);
    loadRoomDoc(b, makeDraft({ code: 'print(2)\n', updatedAt: '2026-12-13T02:00:00.000Z' }), STARTER, null);
    syncBoth(a, b);
    const merged = a.getText('code').toString();
    expect(b.getText('code').toString()).toBe(merged);
    expect([...merged].sort().join('')).toBe([...'print(1)\nprint(2)\n'].sort().join(''));
    expect(merged).toContain('print(1)\n');
    expect(merged).toContain('print(2)\n');
  });

  it('không đụng ID với doc đang mở có lịch sử từ seed code mẫu (clientID 0)', () => {
    const online = new Y.Doc();
    applyDeterministicSeed(online, STARTER);
    replaceYText(online, 'print(1)\n');
    const loaded = new Y.Doc();
    loadRoomDoc(loaded, makeDraft({ code: 'print(2)\n' }), STARTER, null);
    syncBoth(online, loaded);
    const merged = online.getText('code').toString();
    expect(loaded.getText('code').toString()).toBe(merged);
    expect(merged).toContain('print(1)\n');
    expect(merged).toContain('print(2)\n');
    expect(merged).toHaveLength('print(1)\nprint(2)\n'.length);
  });
});
