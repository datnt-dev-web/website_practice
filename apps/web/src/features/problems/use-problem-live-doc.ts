'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Y from 'yjs';
import type { Classroom, ClassroomProblemDraft, UserSummary } from '@starter/shared';
import { accountName } from '@starter/shared';
import { getSupabaseBrowser } from '../../lib/supabase/browser';
import { apiRequest } from '../../services/api';
import {
  applyDeterministicSeed,
  applyRemoteCursorDecorations,
  base64ToUint8,
  bindYTextToMonaco,
  buildPeerCursorCss,
  createLiveTabId,
  peerColorForUser,
  replaceYText,
  uint8ToBase64,
  YJS_LOCAL_ORIGIN,
  type RemotePeerPresence,
} from '../classrooms/yjs-monaco-binding';
import { liveRoomChannel } from './live-room';
import { useProblemDraftSync } from './use-problem-draft-sync';

type RealtimeChannelLike = ReturnType<ReturnType<typeof getSupabaseBrowser>['channel']>;

const DRAFT_LOAD_ORIGIN = 'draft-load';
const REMOTE_BROADCAST_ORIGIN = 'remote-broadcast';
const REMOTE_SYNC_ORIGIN = 'remote-sync';
/** Origin của cập nhật nhận từ người khác trong phòng. */
const REMOTE_ORIGINS = new Set<unknown>([REMOTE_BROADCAST_ORIGIN, REMOTE_SYNC_ORIGIN]);
/**
 * Origin của thay đổi cục bộ không xuất phát từ Monaco (vd. nút "Khôi phục mẫu"). Không dùng YJS_LOCAL_ORIGIN
 * vì binding bỏ qua origin đó (coi là do chính Monaco gõ ra) nên editor sẽ không vẽ lại nội dung mới.
 */
const LOCAL_REPLACE_ORIGIN = 'local-replace';
/**
 * Con trỏ gửi bằng broadcast thay vì presence: Supabase Realtime chỉ cho mỗi kênh 5 lần presence trong 30 giây,
 * vượt là đóng kênh (ClientPresenceRateLimitReached) nên gõ nhiều sẽ mất kết nối liên tục.
 * Presence chỉ dùng một lần lúc vào phòng để biết ai đang mở.
 */
const PEER_CURSOR_EVENT = 'peer-cursor';
const CURSOR_SEND_DELAY_MS = 80;

type PeerCursor = Pick<RemotePeerPresence, 'cursor' | 'selection'>;

/** Băm văn bản (FNV-1a 32 bit) thành clientID Yjs khác 0 và nhỏ hơn 2^31. */
function seedClientId(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash % 0x7ffffffe) + 1;
}

/**
 * clientID seed cho bản nháp chỉ có code, suy ra từ phiên bản bản nháp.
 * Người cùng nạp một phiên bản dựng ra struct giống hệt nên hợp nhất không nhân đôi; phiên bản khác nhau
 * thì khác ID nên chỉ hiện trùng chữ chứ không đụng ID với seed khác mà làm hỏng văn bản.
 */
export function draftSeedClientId(draft: Pick<ClassroomProblemDraft, 'updatedAt' | 'code'>): number {
  return seedClientId(`${draft.updatedAt}\n${draft.code}`);
}

/**
 * clientID seed cho code mẫu, suy ra từ chính nội dung code mẫu: cùng code mẫu thì struct giống hệt,
 * code mẫu đổi giữa hai lần seed thì khác ID nên không có hai struct cùng ID mà khác nội dung.
 */
export function starterSeedClientId(starterCode: string): number {
  return seedClientId(`starter\n${starterCode}`);
}

/** Nhân sự (giáo viên/quản trị) — bài trong localStorage của họ có thể là lời giải mẫu, không đưa vào phòng chung. */
function isStaffUser(user: UserSummary | undefined): boolean {
  return Boolean(user && (user.role === 'admin' || user.roles.includes('teacher') || user.roles.includes('admin')));
}

/**
 * Dựng nội dung ban đầu của Y.Doc phòng: trạng thái Yjs trên server, rồi tới code trên server,
 * rồi bài cũ trong localStorage của người dùng hiện tại (`legacyCode`), cuối cùng là code mẫu.
 */
export function loadRoomDoc(
  ydoc: Y.Doc,
  draft: ClassroomProblemDraft | null,
  starterCode: string,
  legacyCode: string | null,
): void {
  if (draft?.yjsState) {
    try {
      Y.applyUpdate(ydoc, base64ToUint8(draft.yjsState), DRAFT_LOAD_ORIGIN);
      return;
    } catch {
      // Trạng thái hỏng thì dựng lại từ code đã lưu kèm.
    }
  }
  if (draft) {
    // Bản nháp chỉ có code (trạng thái quá lớn hoặc hỏng): seed tất định theo phiên bản bản nháp.
    applyDeterministicSeed(ydoc, draft.code, DRAFT_LOAD_ORIGIN, draftSeedClientId(draft));
    return;
  }
  applyDeterministicSeed(ydoc, starterCode, 'seed-init', starterSeedClientId(starterCode));
  if (legacyCode !== null) {
    // Ghi bài cũ như một lần sửa cục bộ để được tự lưu lên server.
    replaceYText(ydoc, legacyCode, YJS_LOCAL_ORIGIN);
  }
}

/**
 * Hook đồng bộ realtime cho IDE bài tập trong lớp học bằng Yjs CRDT + Supabase Realtime.
 * Mỗi bài một phòng chung: ai mở bài trong lớp (giáo viên lẫn học sinh) cũng sửa và thấy nhau realtime;
 * mỗi người nạp và tự lưu bản nháp của chính mình.
 */
export function useProblemLiveDoc({
  classroomId,
  problemId,
  slug,
  starterCode,
  editable,
  enabled,
  roomChannel,
  localDraftKey,
}: {
  classroomId?: string | undefined;
  problemId?: string | undefined;
  slug: string;
  starterCode: string;
  editable?: boolean | undefined;
  enabled: boolean;
  roomChannel?: string | undefined;
  localDraftKey?: string | undefined;
}) {
  const resolvedChannel = roomChannel ?? (classroomId && problemId ? liveRoomChannel(classroomId, problemId) : null);
  const hasServerDraft = Boolean(problemId);
  const inClassroom = enabled && Boolean(classroomId) && Boolean(resolvedChannel);
  const [tabId] = useState(createLiveTabId);

  const [connected, setConnected] = useState(false);
  const [onlinePeers, setOnlinePeers] = useState<RemotePeerPresence[]>([]);
  // Vị trí con trỏ của người khác theo tabId, nhận qua broadcast (không qua presence).
  const [peerCursors, setPeerCursors] = useState<Record<string, PeerCursor>>({});
  const [editorReadyCount, setEditorReadyCount] = useState(0);
  const [codeText, setCodeText] = useState('');

  const editorRef = useRef<Parameters<typeof bindYTextToMonaco>[2] | null>(null);
  const monacoRef = useRef<Parameters<typeof bindYTextToMonaco>[3] | null>(null);
  const ydocRef = useRef<Y.Doc | null>(null);
  const unbindRef = useRef<(() => void) | null>(null);
  const channelRef = useRef<RealtimeChannelLike | null>(null);
  const decorationsRef = useRef<string[]>([]);

  const principal = useQuery({
    queryKey: ['me'],
    enabled,
    queryFn: () => apiRequest<UserSummary>('/auth/me'),
  });
  const currentUser = principal.data?.data;

  const classroomQuery = useQuery({
    queryKey: ['classroom', classroomId],
    enabled: inClassroom,
    queryFn: () => apiRequest<Classroom>(`/classrooms/${classroomId}`),
  });
  const isClassroomOwner = classroomQuery.data?.data.memberStatus === 'owner';

  // Chỉ dùng để hiện nhãn "(GV)" trong danh sách người đang mở, không quyết định quyền sửa.
  const isTeacher = Boolean(editable || isClassroomOwner || isStaffUser(currentUser));

  const currentUserId = currentUser?.id;
  const active = inClassroom && Boolean(currentUserId);
  // Ai mở bài trong lớp cũng được sửa phòng chung.
  const canEdit = active;

  const draftSync = useProblemDraftSync({
    classroomId,
    problemId,
    studentId: currentUserId,
    enabled: active && hasServerDraft,
  });
  const { initialDraft, scheduleSave } = draftSync;
  const draftLoaded = hasServerDraft ? initialDraft !== undefined : true;
  // Y.Doc của phòng được khởi tạo ngay trong lượt effect đầu tiên sau khi bản nháp về (cùng lượt với effect
  // cập nhật tùy chọn của editor), nên cờ này suy ra trực tiếp; trước đó editor chỉ đọc và chưa vào kênh realtime.
  const ready = active && draftLoaded;

  const isTeacherRef = useRef(isTeacher);
  const canEditRef = useRef(canEdit);
  const currentUserRef = useRef(currentUser);
  const initialDraftRef = useRef(initialDraft);
  // Đọc qua ref để đổi code mẫu (vd. tải lại đề) không dựng lại Y.Doc từ bản nháp cũ rồi lưu đè bài đang làm.
  const starterCodeRef = useRef(starterCode);
  const slugRef = useRef(slug);
  const localDraftKeyRef = useRef(localDraftKey);

  useEffect(() => {
    isTeacherRef.current = isTeacher;
    canEditRef.current = canEdit;
    currentUserRef.current = currentUser;
    initialDraftRef.current = initialDraft;
    starterCodeRef.current = starterCode;
    slugRef.current = slug;
    localDraftKeyRef.current = localDraftKey;
  }, [canEdit, currentUser, initialDraft, isTeacher, localDraftKey, slug, starterCode]);

  // Khởi tạo Y.Doc cho phòng hiện tại sau khi đã nạp xong bản nháp server, để không sửa gì trước khi có nội dung gốc.
  // Effect khai báo sau effect đồng bộ ref nên initialDraftRef đã là bản nháp của phòng này.
  useEffect(() => {
    if (!active || !resolvedChannel || !currentUserId || !draftLoaded) {
      unbindRef.current?.();
      unbindRef.current = null;
      ydocRef.current?.destroy();
      ydocRef.current = null;
      return;
    }

    const ydoc = new Y.Doc();
    const yText = ydoc.getText('code');

    ydoc.on('update', (update, origin) => {
      const nextText = yText.toString();
      setCodeText(nextText);

      const isLocal = origin === YJS_LOCAL_ORIGIN || origin === LOCAL_REPLACE_ORIGIN;
      if (!isLocal && !REMOTE_ORIGINS.has(origin)) return;
      const user = currentUserRef.current;
      if (!user || !canEditRef.current) return;

      if (isLocal) {
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'yjs-update',
          payload: { senderId: user.id, senderTabId: tabId, update: uint8ToBase64(update) },
        });
      }
      if (hasServerDraft) {
        // Lưu cả sửa đổi từ xa: mỗi người có bản nháp riêng, nên phần người khác sửa giúp phải vào bản nháp của mình.
        // Nạp bản nháp / seed code mẫu không thuộc hai nhánh trên nên mở phòng không kích hoạt lưu.
        scheduleSave(nextText, uint8ToBase64(Y.encodeStateAsUpdate(ydoc)));
      } else if (localDraftKeyRef.current && typeof window !== 'undefined') {
        window.localStorage.setItem(localDraftKeyRef.current, nextText);
      }
    });

    const draft = hasServerDraft ? (initialDraftRef.current ?? null) : null;
    let legacyCode: string | null = null;
    if (!draft && typeof window !== 'undefined' && (localDraftKeyRef.current || !isStaffUser(currentUserRef.current))) {
      // Di trú bài làm cũ trong localStorage của học sinh sang bản nháp server hoặc giữ nháp cục bộ cho câu tự luận độc lập.
      const draftKey = localDraftKeyRef.current ?? `problem-draft:${slugRef.current}`;
      legacyCode = window.localStorage.getItem(draftKey);
    }
    loadRoomDoc(ydoc, draft, starterCodeRef.current, legacyCode);

    ydocRef.current = ydoc;

    if (editorRef.current && monacoRef.current) {
      unbindRef.current?.();
      unbindRef.current = bindYTextToMonaco(ydoc, yText, editorRef.current, monacoRef.current);
    }

    return () => {
      unbindRef.current?.();
      unbindRef.current = null;
      ydoc.destroy();
      if (ydocRef.current === ydoc) ydocRef.current = null;
    };
  }, [active, currentUserId, draftLoaded, hasServerDraft, resolvedChannel, scheduleSave, tabId]);

  // Kết nối kênh Supabase Realtime Broadcast + Presence của phòng chung, chỉ sau khi Y.Doc đã khởi tạo
  // để cập nhật/yêu cầu đồng bộ của người khác không bị bỏ qua hay áp lên doc rỗng.
  useEffect(() => {
    if (!ready || !classroomId || !resolvedChannel || !currentUser) return;
    const supabase = getSupabaseBrowser();
    const channel = supabase.channel(resolvedChannel, {
      config: { presence: { key: `${currentUser.id}:${tabId}` } },
    });
    channelRef.current = channel;

    const myColor = peerColorForUser(currentUser.id);
    const myUsername = accountName(currentUser.email);

    const syncPresence = () => {
      const state = channel.presenceState() as Record<string, RemotePeerPresence[]>;
      const list: RemotePeerPresence[] = [];
      for (const entries of Object.values(state)) {
        const latest = entries[entries.length - 1];
        if (latest) list.push(latest);
      }
      setOnlinePeers(list);
    };

    const requestSync = () => {
      if (!ydocRef.current) return;
      const sv = uint8ToBase64(Y.encodeStateVector(ydocRef.current));
      void channel.send({
        type: 'broadcast',
        event: 'yjs-sync-req',
        payload: { senderId: currentUser.id, senderTabId: tabId, stateVector: sv },
      });
    };

    channel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('broadcast', { event: 'yjs-update' }, ({ payload }: { payload?: unknown }) => {
        const data = payload as { senderId?: string; senderTabId?: string; update?: string } | undefined;
        if (!data?.senderId || !data.update) return;
        if (data.senderTabId ? data.senderTabId === tabId : data.senderId === currentUser.id) return;
        if (!ydocRef.current) return;
        try {
          Y.applyUpdate(ydocRef.current, base64ToUint8(data.update), REMOTE_BROADCAST_ORIGIN);
        } catch {
          // Bỏ qua gói CRDT không hợp lệ.
        }
      })
      .on('broadcast', { event: 'yjs-sync-req' }, ({ payload }: { payload?: unknown }) => {
        const data = payload as { senderId?: string; senderTabId?: string; stateVector?: string } | undefined;
        if (!data?.senderId || !data.stateVector) return;
        if (data.senderTabId ? data.senderTabId === tabId : data.senderId === currentUser.id) return;
        if (!ydocRef.current || !canEditRef.current) return;
        try {
          const diff = Y.encodeStateAsUpdate(ydocRef.current, base64ToUint8(data.stateVector));
          void channel.send({
            type: 'broadcast',
            event: 'yjs-sync-res',
            payload: {
              senderId: currentUser.id,
              senderTabId: tabId,
              targetId: data.senderId,
              targetTabId: data.senderTabId,
              update: uint8ToBase64(diff),
            },
          });
        } catch {
          // Bỏ qua nếu vector trạng thái không hợp lệ.
        }
      })
      .on('broadcast', { event: 'yjs-sync-res' }, ({ payload }: { payload?: unknown }) => {
        const data = payload as {
          senderId?: string;
          targetId?: string;
          targetTabId?: string;
          update?: string;
        } | undefined;
        if (!data?.senderId || !data.update) return;
        if (data.targetTabId ? data.targetTabId !== tabId : (data.targetId && data.targetId !== currentUser.id)) return;
        if (!ydocRef.current) return;
        try {
          Y.applyUpdate(ydocRef.current, base64ToUint8(data.update), REMOTE_SYNC_ORIGIN);
        } catch {
          // Bỏ qua nếu gói đồng bộ không hợp lệ.
        }
      })
      .on('broadcast', { event: PEER_CURSOR_EVENT }, ({ payload }: { payload?: unknown }) => {
        const data = payload as ({ senderTabId?: string } & Partial<PeerCursor>) | undefined;
        if (!data?.senderTabId || data.senderTabId === tabId) return;
        const senderTabId = data.senderTabId;
        setPeerCursors((prev) => ({
          ...prev,
          [senderTabId]: { cursor: data.cursor ?? null, selection: data.selection ?? null },
        }));
      })
      .on('broadcast', { event: 'yjs-peer-ready' }, ({ payload }: { payload?: unknown }) => {
        const data = payload as { senderTabId?: string } | undefined;
        if (data?.senderTabId === tabId) return;
        requestSync();
      })
      .subscribe((status: string) => {
        const isJoined = status === 'SUBSCRIBED';
        setConnected(isJoined);
        if (!isJoined) return;

        void channel.track({
          userId: currentUser.id,
          tabId,
          username: myUsername,
          color: myColor,
          isTeacher: isTeacherRef.current,
          canEdit: canEditRef.current,
          cursor: null,
          selection: null,
        } satisfies RemotePeerPresence);

        // Hỏi phần còn thiếu từ người đã trong phòng, rồi báo để họ hỏi lại phần mà tab này có.
        requestSync();
        if (canEditRef.current) {
          void channel.send({
            type: 'broadcast',
            event: 'yjs-peer-ready',
            payload: { senderId: currentUser.id, senderTabId: tabId },
          });
        }
      });

    return () => {
      setConnected(false);
      setOnlinePeers([]);
      setPeerCursors({});
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [classroomId, currentUser, ready, resolvedChannel, tabId]);

  useEffect(() => {
    if (!connected || !channelRef.current || !currentUser) return;
    void channelRef.current.track({
      userId: currentUser.id,
      tabId,
      username: accountName(currentUser.email),
      color: peerColorForUser(currentUser.id),
      isTeacher,
      canEdit,
      cursor: null,
      selection: null,
    } satisfies RemotePeerPresence);
  }, [canEdit, connected, currentUser, isTeacher, tabId]);

  useEffect(() => {
    if (!editorRef.current || !monacoRef.current || !ydocRef.current) return;
    unbindRef.current?.();
    unbindRef.current = bindYTextToMonaco(
      ydocRef.current,
      ydocRef.current.getText('code'),
      editorRef.current,
      monacoRef.current,
    );
    return () => {
      unbindRef.current?.();
      unbindRef.current = null;
    };
  }, [editorReadyCount]);

  const remotePeers = useMemo(
    () =>
      onlinePeers
        .filter((peer) => (peer.tabId ? peer.tabId !== tabId : peer.userId !== currentUser?.id))
        .map((peer) => {
          const position = peer.tabId ? peerCursors[peer.tabId] : undefined;
          return position ? { ...peer, ...position } : peer;
        }),
    [onlinePeers, peerCursors, currentUser?.id, tabId],
  );
  const peerCss = useMemo(() => buildPeerCursorCss(remotePeers), [remotePeers]);

  useEffect(() => {
    if (!editorRef.current || !monacoRef.current) return;
    decorationsRef.current = applyRemoteCursorDecorations(
      editorRef.current,
      monacoRef.current,
      decorationsRef.current,
      remotePeers,
    );
  }, [remotePeers, editorReadyCount]);

  function handleEditorMount(
    editor: {
      getModel(): unknown;
      deltaDecorations: unknown;
      getPosition(): { lineNumber: number; column: number } | null;
      onDidChangeCursorSelection: (
        cb: (ev: {
          selection?: {
            startLineNumber: number;
            startColumn: number;
            endLineNumber: number;
            endColumn: number;
          };
        }) => void,
      ) => void;
    },
    monaco: unknown,
  ) {
    editorRef.current = editor as unknown as Parameters<typeof bindYTextToMonaco>[2];
    monacoRef.current = monaco as unknown as Parameters<typeof bindYTextToMonaco>[3];
    setEditorReadyCount((c) => c + 1);

    let cursorTimer: number | null = null;
    editor.onDidChangeCursorSelection((ev) => {
      if (cursorTimer) window.clearTimeout(cursorTimer);
      cursorTimer = window.setTimeout(() => {
        if (!channelRef.current) return;
        const pos = editor.getPosition();
        const sel = ev.selection;
        void channelRef.current.send({
          type: 'broadcast',
          event: PEER_CURSOR_EVENT,
          payload: {
            senderTabId: tabId,
            cursor: pos ? { lineNumber: pos.lineNumber, column: pos.column } : null,
            selection: sel
              ? {
                  startLineNumber: sel.startLineNumber,
                  startColumn: sel.startColumn,
                  endLineNumber: sel.endLineNumber,
                  endColumn: sel.endColumn,
                }
              : null,
          } satisfies { senderTabId: string } & PeerCursor,
        });
      }, CURSOR_SEND_DELAY_MS);
    });
  }

  // Chưa vào phòng (vd. đang tải người dùng) thì hiển thị code mẫu.
  const shownCode = active ? codeText : starterCode;

  function getCode(): string {
    return ydocRef.current?.getText('code').toString() ?? shownCode;
  }

  function setCode(nextCode: string) {
    if (ydocRef.current) replaceYText(ydocRef.current, nextCode, LOCAL_REPLACE_ORIGIN);
  }

  return {
    connected,
    isTeacher,
    canEdit,
    ready,
    saveError: draftSync.saveError,
    loadError: draftSync.loadError,
    retryLoad: draftSync.retryLoad,
    onlinePeers,
    remotePeers,
    peerCss,
    codeText: shownCode,
    getCode,
    setCode,
    handleEditorMount,
  };
}
