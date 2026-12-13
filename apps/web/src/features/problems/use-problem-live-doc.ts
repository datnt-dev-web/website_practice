'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Y from 'yjs';
import type { Classroom, UserSummary } from '@starter/shared';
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
import { canWriteLiveRoom, liveRoomChannel } from './live-room';

type RealtimeChannelLike = ReturnType<ReturnType<typeof getSupabaseBrowser>['channel']>;

/**
 * Giá trị `studentId` đặc biệt: hook tự chọn phòng theo người đang đăng nhập — học sinh vào phòng của chính mình,
 * giáo viên chưa vào phòng nào. Cần vì chỉ hook mới biết người dùng có phải giáo viên hay không.
 */
export const OWN_STUDENT_ROOM = 'own-student-room';

/**
 * Hook đồng bộ realtime cho IDE bài tập trong lớp học bằng Yjs CRDT + Supabase Realtime.
 * Mỗi học sinh một phòng riêng; học sinh chủ phòng và giáo viên cùng sửa. `studentId` rỗng thì không kết nối.
 */
export function useProblemLiveDoc({
  classroomId,
  problemId,
  starterCode,
  problemOwnerId,
  editable,
  studentId,
  enabled,
}: {
  classroomId?: string | undefined;
  problemId?: string | undefined;
  slug: string;
  starterCode: string;
  problemOwnerId?: string | undefined;
  editable?: boolean | undefined;
  studentId: string | undefined;
  enabled: boolean;
}) {
  const inClassroom = enabled && Boolean(classroomId) && Boolean(problemId);
  const [tabId] = useState(createLiveTabId);

  const [connected, setConnected] = useState(false);
  const [onlinePeers, setOnlinePeers] = useState<RemotePeerPresence[]>([]);
  const [editorReadyCount, setEditorReadyCount] = useState(0);
  const [codeText, setCodeText] = useState('');

  const editorRef = useRef<Parameters<typeof bindYTextToMonaco>[2] | null>(null);
  const monacoRef = useRef<Parameters<typeof bindYTextToMonaco>[3] | null>(null);
  const ydocRef = useRef<Y.Doc | null>(null);
  const unbindRef = useRef<(() => void) | null>(null);
  const channelRef = useRef<RealtimeChannelLike | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const teacherIdsRef = useRef<Set<string>>(new Set());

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
  const classroomOwnerId = classroomQuery.data?.data.ownerId;
  const isClassroomOwner = classroomQuery.data?.data.memberStatus === 'owner';

  const isTeacher = Boolean(
    editable ||
      isClassroomOwner ||
      currentUser?.role === 'admin' ||
      currentUser?.roles.includes('teacher') ||
      currentUser?.roles.includes('admin'),
  );

  // Chỉ chọn phòng "của chính mình" khi đã biết chắc người dùng có phải giáo viên không,
  // tránh giáo viên lỡ vào phòng mang id của mình trong lúc dữ liệu lớp còn đang tải.
  const ownRoomResolved = Boolean(currentUser) && classroomQuery.isFetched;
  let roomStudentId: string | undefined = studentId;
  if (studentId === OWN_STUDENT_ROOM) {
    roomStudentId = ownRoomResolved && !isTeacher ? currentUser?.id : undefined;
  }
  const active = inClassroom && Boolean(roomStudentId);
  const canEdit = Boolean(
    currentUser &&
      roomStudentId &&
      canWriteLiveRoom(roomStudentId, currentUser.id, new Set(isTeacher ? [currentUser.id] : [])),
  );

  const isTeacherRef = useRef(isTeacher);
  const canEditRef = useRef(canEdit);
  const currentUserRef = useRef(currentUser);
  const roomStudentIdRef = useRef(roomStudentId);
  const problemOwnerIdRef = useRef(problemOwnerId ?? '');
  const classroomOwnerIdRef = useRef(classroomOwnerId ?? '');

  useEffect(() => {
    isTeacherRef.current = isTeacher;
    canEditRef.current = canEdit;
    currentUserRef.current = currentUser;
    roomStudentIdRef.current = roomStudentId;
    problemOwnerIdRef.current = problemOwnerId ?? '';
    classroomOwnerIdRef.current = classroomOwnerId ?? '';
    if (isTeacher && currentUser) {
      teacherIdsRef.current.add(currentUser.id);
    }
  }, [canEdit, classroomOwnerId, currentUser, isTeacher, problemOwnerId, roomStudentId]);

  /** Kênh công khai nên chỉ nhận cập nhật từ học sinh chủ phòng hoặc giáo viên đã biết. */
  const isAllowedSender = useCallback((senderId: string): boolean => {
    const roomOwner = roomStudentIdRef.current;
    if (!roomOwner) return false;
    const teacherIds = new Set(teacherIdsRef.current);
    if (problemOwnerIdRef.current) teacherIds.add(problemOwnerIdRef.current);
    if (classroomOwnerIdRef.current) teacherIds.add(classroomOwnerIdRef.current);
    return canWriteLiveRoom(roomOwner, senderId, teacherIds);
  }, []);

  // Khởi tạo Y.Doc cho phòng hiện tại. Phòng học sinh không dùng localStorage (bản nháp sẽ lưu trên server).
  useEffect(() => {
    if (!active || !problemId || !roomStudentId) {
      unbindRef.current?.();
      unbindRef.current = null;
      ydocRef.current?.destroy();
      ydocRef.current = null;
      return;
    }

    const ydoc = new Y.Doc();
    const yText = ydoc.getText('code');

    ydoc.on('update', (update, origin) => {
      setCodeText(yText.toString());

      if (origin !== YJS_LOCAL_ORIGIN) return;
      const user = currentUserRef.current;
      if (!user || !canEditRef.current) return;

      void channelRef.current?.send({
        type: 'broadcast',
        event: 'yjs-update',
        payload: { senderId: user.id, senderTabId: tabId, update: uint8ToBase64(update) },
      });
    });

    // Seed tất định (clientID cố định) để mọi người trong phòng hợp nhất mà không nhân đôi code mẫu.
    applyDeterministicSeed(ydoc, starterCode, 'seed-init');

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
  }, [active, problemId, roomStudentId, starterCode, tabId]);

  // Kết nối kênh Supabase Realtime Broadcast + Presence cho phòng của học sinh.
  useEffect(() => {
    if (!active || !classroomId || !problemId || !roomStudentId || !currentUser) return;
    const supabase = getSupabaseBrowser();
    const channel = supabase.channel(liveRoomChannel(classroomId, problemId, roomStudentId), {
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
        if (latest) {
          list.push(latest);
          if (latest.isTeacher) teacherIdsRef.current.add(latest.userId);
        }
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
        if (!isAllowedSender(data.senderId) || !ydocRef.current) return;
        try {
          Y.applyUpdate(ydocRef.current, base64ToUint8(data.update), 'remote-broadcast');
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
        if (!isAllowedSender(data.senderId) || !ydocRef.current) return;
        try {
          Y.applyUpdate(ydocRef.current, base64ToUint8(data.update), 'remote-sync');
        } catch {
          // Bỏ qua nếu gói đồng bộ không hợp lệ.
        }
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
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [active, classroomId, currentUser, isAllowedSender, problemId, roomStudentId, tabId]);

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
    () => onlinePeers.filter((peer) => (peer.tabId ? peer.tabId !== tabId : peer.userId !== currentUser?.id)),
    [onlinePeers, currentUser?.id, tabId],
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
        const user = currentUserRef.current;
        if (!user || !channelRef.current) return;
        const pos = editor.getPosition();
        const sel = ev.selection;
        void channelRef.current.track({
          userId: user.id,
          tabId,
          username: accountName(user.email),
          color: peerColorForUser(user.id),
          isTeacher: isTeacherRef.current,
          canEdit: canEditRef.current,
          cursor: pos ? { lineNumber: pos.lineNumber, column: pos.column } : null,
          selection: sel
            ? {
                startLineNumber: sel.startLineNumber,
                startColumn: sel.startColumn,
                endLineNumber: sel.endLineNumber,
                endColumn: sel.endColumn,
              }
            : null,
        } satisfies RemotePeerPresence);
      }, 80);
    });
  }

  // Chưa vào phòng nào (vd. giáo viên chưa chọn học sinh) thì hiển thị code mẫu.
  const shownCode = active ? codeText : starterCode;

  function getCode(): string {
    return ydocRef.current?.getText('code').toString() ?? shownCode;
  }

  function setCode(nextCode: string) {
    if (ydocRef.current) replaceYText(ydocRef.current, nextCode, YJS_LOCAL_ORIGIN);
  }

  return {
    connected,
    isTeacher,
    canEdit,
    // Lỗi lưu bản nháp lên server; chưa lưu server nên tạm luôn null.
    saveError: null as string | null,
    onlinePeers,
    remotePeers,
    peerCss,
    codeText: shownCode,
    getCode,
    setCode,
    handleEditorMount,
  };
}
