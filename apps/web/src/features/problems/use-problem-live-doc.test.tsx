import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { ClassroomProblemDraft } from '@starter/shared';
import { apiRequest } from '../../services/api';
import { replaceYText, uint8ToBase64 } from '../classrooms/yjs-monaco-binding';
import { DRAFT_AUTOSAVE_DELAY_MS } from './live-room';
import { loadRoomDoc, useProblemLiveDoc } from './use-problem-live-doc';

type Handler = (event: { payload?: unknown }) => void;

/** Kênh Supabase giả: ghi lại handler, lệnh subscribe và các gói đã gửi. */
const fakeChannel = {
  handlers: new Map<string, Handler>(),
  subscribed: false,
  names: [] as string[],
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
  getSupabaseBrowser: () => ({
    channel: (name: string) => {
      fakeChannel.names.push(name);
      return fakeChannel;
    },
    removeChannel: vi.fn(),
  }),
}));

const apiRequestMock = vi.mocked(apiRequest);
const STUDENT = { id: 's1', email: 's1@example.com', role: 'student', roles: ['student'] };
const TEACHER = { id: 't1', email: 't1@example.com', role: 'student', roles: ['teacher'] };
const STARTER = 'def solve():\n    pass\n';

let resolveDraft: (draft: ClassroomProblemDraft | null) => void = () => undefined;
let me = STUDENT;
let DRAFT_PATH = '';

/** Đổi người đăng nhập; bản nháp luôn nằm ở `drafts/{id của chính người đó}`. */
function loginAs(user: typeof STUDENT) {
  me = user;
  DRAFT_PATH = `/classrooms/c1/problems/p1/drafts/${user.id}`;
}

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
    fakeChannel.names = [];
    fakeChannel.send.mockClear();
    loginAs(STUDENT);
    apiRequestMock.mockReset();
    apiRequestMock.mockImplementation(async (path, init) => {
      if (path === '/auth/me') {
        return { success: true, data: me };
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

  it('giáo viên và học sinh cùng bài vào cùng một kênh, mỗi người nạp và lưu bản nháp của chính mình', async () => {
    for (const user of [TEACHER, STUDENT]) {
      loginAs(user);
      const { result, unmount } = setup();
      await advance(0);
      expect(result.current.canEdit).toBe(true);
      expect(apiRequestMock).toHaveBeenCalledWith(DRAFT_PATH);
      resolveDraft(null);
      await advance(0);
      act(() => result.current.setCode(`# ${user.id}`));
      await advance(DRAFT_AUTOSAVE_DELAY_MS);
      expect(putCalls()).toHaveLength(1);
      unmount();
    }
    expect(fakeChannel.names).toEqual(['classroom-problem-room:c1:p1', 'classroom-problem-room:c1:p1']);
  });

  it('nhận cập nhật từ bất kỳ ai trong kênh, kể cả người không phải giáo viên hay chủ bài', async () => {
    const { result } = setup();
    await advance(0);
    resolveDraft(makeDraft({ code: 'x = 1' }));
    await advance(0);

    const remote = new Y.Doc();
    remote.getText('code').insert(0, '# bạn khác ');
    act(() => {
      fakeChannel.handlers.get('yjs-update')?.({
        payload: { senderId: 'stranger', senderTabId: 'other', update: uint8ToBase64(Y.encodeStateAsUpdate(remote)) },
      });
    });
    expect(result.current.codeText).toContain('# bạn khác ');
  });

  it('bản nháp chỉ có code (yjsState null) thì nạp code, không dùng code mẫu', async () => {
    const { result } = setup();
    await advance(0);
    resolveDraft(makeDraft({ code: 'x = 1' }));
    await advance(0);
    expect(result.current.codeText).toBe('x = 1');
  });

  it('chưa có bản nháp: di trú bài trong localStorage của người dùng hiện tại, giữ key và tự lưu lên server', async () => {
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

  it('giáo viên có bài cũ trong localStorage thì không di trú vào phòng chung và không lưu nó', async () => {
    loginAs(TEACHER);
    window.localStorage.setItem('problem-draft:sum', 'print("model solution")');
    const { result } = setup();
    await advance(0);
    resolveDraft(null);
    await advance(DRAFT_AUTOSAVE_DELAY_MS * 2);
    expect(result.current.codeText).toBe(STARTER);
    expect(JSON.stringify(fakeChannel.send.mock.calls)).not.toContain('model solution');
    expect(putCalls().some(([, init]) => String(init?.body).includes('model solution'))).toBe(false);
    expect(putCalls()).toHaveLength(0);
  });

  it('nạp bản nháp hay seed code mẫu không tự lưu; cập nhật từ xa (broadcast và sync) thì tự lưu sau debounce', async () => {
    const { result } = setup();
    await advance(0);
    resolveDraft(makeDraft({ code: 'x = 1' }));
    await advance(DRAFT_AUTOSAVE_DELAY_MS * 2);
    expect(putCalls()).toHaveLength(0);

    const remote = new Y.Doc();
    remote.getText('code').insert(0, '# GV');
    act(() => {
      fakeChannel.handlers.get('yjs-update')?.({
        payload: { senderId: 't1', senderTabId: 'other', update: uint8ToBase64(Y.encodeStateAsUpdate(remote)) },
      });
    });
    expect(result.current.codeText).toContain('# GV');
    // Chưa hết thời gian debounce thì chưa lưu.
    await advance(DRAFT_AUTOSAVE_DELAY_MS - 1);
    expect(putCalls()).toHaveLength(0);
    await advance(1);
    expect(putCalls()).toHaveLength(1);
    expect(JSON.parse(String(putCalls()[0]![1]?.body)).code).toContain('# GV');

    remote.getText('code').insert(0, '# sửa ');
    act(() => {
      fakeChannel.handlers.get('yjs-sync-res')?.({
        payload: { senderId: 't1', targetTabId: undefined, targetId: STUDENT.id, update: uint8ToBase64(Y.encodeStateAsUpdate(remote)) },
      });
    });
    await advance(DRAFT_AUTOSAVE_DELAY_MS);
    expect(putCalls()).toHaveLength(2);
    expect(JSON.parse(String(putCalls()[1]![1]?.body)).code).toContain('# sửa ');

    act(() => result.current.setCode('print(2)'));
    await advance(DRAFT_AUTOSAVE_DELAY_MS);
    expect(putCalls()).toHaveLength(3);
    expect(JSON.parse(String(putCalls()[2]![1]?.body)).code).toBe('print(2)');
  });

  it('di chuyển con trỏ gửi qua broadcast, không gọi presence track (Supabase chỉ cho 5 lần/30 giây rồi đóng kênh)', async () => {
    fakeChannel.track.mockClear();
    const { result } = setup();
    await advance(0);
    resolveDraft(makeDraft({ code: 'x = 1' }));
    await advance(0);
    const tracksAfterJoin = fakeChannel.track.mock.calls.length;
    expect(tracksAfterJoin).toBeGreaterThan(0);

    let onSelection: (ev: { selection?: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number } }) => void = () => undefined;
    let column = 1;
    const fakeEditor = {
      getModel: () => null,
      deltaDecorations: () => [],
      getPosition: () => ({ lineNumber: 1, column }),
      onDidChangeCursorSelection: (cb: typeof onSelection) => {
        onSelection = cb;
      },
    };
    act(() => result.current.handleEditorMount(fakeEditor, {}));

    for (let i = 0; i < 20; i += 1) {
      column = i + 2;
      onSelection({ selection: { startLineNumber: 1, startColumn: column, endLineNumber: 1, endColumn: column } });
      await advance(200);
    }

    expect(fakeChannel.track.mock.calls.length).toBe(tracksAfterJoin);
    const cursorSends = fakeChannel.send.mock.calls.filter(
      (call) => (call as unknown as [{ event: string }])[0].event === 'peer-cursor',
    );
    expect(cursorSends.length).toBeGreaterThan(0);
  });

  it('setCode (vd. Khôi phục mẫu) cập nhật cả nội dung đang hiện trên editor, phát cho người khác và tự lưu', async () => {
    const { result } = setup();
    await advance(0);
    resolveDraft(makeDraft({ code: 'x = 1' }));
    await advance(0);

    let value = '';
    const fakeModel = {
      getValue: () => value,
      setValue: (next: string) => {
        value = next;
      },
      getPositionAt: (offset: number) => {
        const before = value.slice(0, offset).split('\n');
        return { lineNumber: before.length, column: before[before.length - 1]!.length + 1 };
      },
      applyEdits: (edits: Array<{ range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number }; text: string }>) => {
        const toOffset = (line: number, col: number) =>
          value.split('\n').slice(0, line - 1).reduce((sum, l) => sum + l.length + 1, 0) + col - 1;
        for (const edit of edits) {
          const start = toOffset(edit.range.startLineNumber, edit.range.startColumn);
          const end = toOffset(edit.range.endLineNumber, edit.range.endColumn);
          value = value.slice(0, start) + edit.text + value.slice(end);
        }
      },
      onDidChangeContent: () => ({ dispose: () => undefined }),
    };
    const fakeEditor = {
      getModel: () => fakeModel,
      deltaDecorations: () => [],
      getPosition: () => null,
      onDidChangeCursorSelection: () => undefined,
    };
    act(() => result.current.handleEditorMount(fakeEditor, { Range: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    } }));
    expect(value).toBe('x = 1');

    fakeChannel.send.mockClear();
    act(() => result.current.setCode(STARTER));
    expect(value).toBe(STARTER);
    expect(
      fakeChannel.send.mock.calls.some((call) => (call as unknown as [{ event: string }])[0].event === 'yjs-update'),
    ).toBe(true);
    await advance(DRAFT_AUTOSAVE_DELAY_MS);
    expect(JSON.parse(String(putCalls().at(-1)![1]?.body)).code).toBe(STARTER);
  });

  it('nhận con trỏ của người khác qua broadcast và gắn vào danh sách người đang mở', async () => {
    const { result } = setup();
    await advance(0);
    resolveDraft(makeDraft({ code: 'x = 1' }));
    await advance(0);

    const peer = { userId: 't1', tabId: 'tab-gv', username: 't1', color: '#f00', isTeacher: true, canEdit: true, cursor: null, selection: null };
    act(() => {
      (fakeChannel as unknown as { presenceState: () => unknown }).presenceState = () => ({ 't1:tab-gv': [peer] });
      fakeChannel.handlers.get('sync')?.({});
    });
    act(() => {
      fakeChannel.handlers.get('peer-cursor')?.({
        payload: { senderTabId: 'tab-gv', cursor: { lineNumber: 1, column: 3 }, selection: null },
      });
    });
    expect(result.current.remotePeers).toEqual([{ ...peer, cursor: { lineNumber: 1, column: 3 } }]);
    (fakeChannel as unknown as { presenceState: () => unknown }).presenceState = () => ({});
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

  it('không đụng ID với doc đang mở có lịch sử từ seed code mẫu', () => {
    const online = new Y.Doc();
    loadRoomDoc(online, null, STARTER, null);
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

describe('loadRoomDoc khi seed code mẫu', () => {
  function syncBoth(a: Y.Doc, b: Y.Doc) {
    const aToB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
    const bToA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
    Y.applyUpdate(b, aToB, 'remote-sync');
    Y.applyUpdate(a, bToA, 'remote-sync');
  }

  it('code mẫu khác nhau thì hợp nhất ra cả hai đoạn nguyên vẹn, không trộn lẫn', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    loadRoomDoc(a, null, 'def old():\n    pass\n', null);
    loadRoomDoc(b, null, 'def new():\n    return 1\n', null);
    syncBoth(a, b);
    const merged = a.getText('code').toString();
    expect(b.getText('code').toString()).toBe(merged);
    expect(merged).toContain('def old():\n    pass\n');
    expect(merged).toContain('def new():\n    return 1\n');
    expect(merged).toHaveLength('def old():\n    pass\n'.length + 'def new():\n    return 1\n'.length);
  });

  it('cùng code mẫu thì hợp nhất chỉ còn một bản', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    loadRoomDoc(a, null, STARTER, null);
    loadRoomDoc(b, null, STARTER, null);
    syncBoth(a, b);
    expect(a.getText('code').toString()).toBe(STARTER);
    expect(b.getText('code').toString()).toBe(STARTER);
  });
});

describe('useProblemLiveDoc cho câu tự luận độc lập (không có problemId)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    fakeChannel.handlers.clear();
    fakeChannel.subscribed = false;
    fakeChannel.names = [];
    fakeChannel.send.mockClear();
    loginAs(STUDENT);
    apiRequestMock.mockReset();
    apiRequestMock.mockImplementation(async (path) => {
      if (path === '/auth/me') return { success: true, data: me };
      if (path === '/classrooms/c1') return { success: true, data: { ownerId: 't1', memberStatus: 'active' } };
      throw new Error(`unexpected ${path}`);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('vào phòng realtime riêng và lưu bản nháp vào localStorage mà không gọi API drafts', async () => {
    window.localStorage.setItem('practice-draft:set1:q1', 'print("old")');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () =>
        useProblemLiveDoc({
          classroomId: 'c1',
          slug: 'q1',
          starterCode: STARTER,
          enabled: true,
          roomChannel: 'classroom-practice-room:c1:set1:q1',
          localDraftKey: 'practice-draft:set1:q1',
        }),
      { wrapper },
    );

    await advance(0);
    expect(result.current.ready).toBe(true);
    expect(result.current.connected).toBe(true);
    expect(result.current.codeText).toBe('print("old")');
    expect(fakeChannel.names).toContain('classroom-practice-room:c1:set1:q1');

    act(() => result.current.setCode('print("updated")'));
    await advance(0);
    expect(window.localStorage.getItem('practice-draft:set1:q1')).toBe('print("updated")');
    expect(fakeChannel.send).toHaveBeenCalledWith(expect.objectContaining({ event: 'yjs-update' }));
  });
});
