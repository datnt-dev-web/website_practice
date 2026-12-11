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

type RealtimeChannelLike = ReturnType<ReturnType<typeof getSupabaseBrowser>['channel']>;

function readSavedProblemDraft(slug: string): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(`problem-draft:${slug}`);
}

/** Hook đồng bộ realtime mặc định cho IDE bài tập trong lớp học bằng Yjs CRDT + Supabase Realtime. */
export function useProblemLiveDoc({
  classroomId,
  problemId,
  slug,
  starterCode,
  problemOwnerId,
  editable,
  enabled,
}: {
  classroomId?: string | undefined;
  problemId?: string | undefined;
  slug: string;
  starterCode: string;
  problemOwnerId?: string | undefined;
  editable?: boolean | undefined;
  enabled: boolean;
}) {
  const active = enabled && Boolean(classroomId) && Boolean(problemId);
  const [tabId] = useState(createLiveTabId);

  const [connected, setConnected] = useState(false);
  const [onlinePeers, setOnlinePeers] = useState<RemotePeerPresence[]>([]);
  const [coEditorIds, setCoEditorIds] = useState<string[]>([]);
  const [editorReadyCount, setEditorReadyCount] = useState(0);
  const [codeText, setCodeText] = useState<string>(() => readSavedProblemDraft(slug) ?? starterCode);

  const editorRef = useRef<Parameters<typeof bindYTextToMonaco>[2] | null>(null);
  const monacoRef = useRef<Parameters<typeof bindYTextToMonaco>[3] | null>(null);
  const ydocRef = useRef<Y.Doc | null>(null);
  const unbindRef = useRef<(() => void) | null>(null);
  const channelRef = useRef<RealtimeChannelLike | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const teacherIdsRef = useRef<Set<string>>(new Set());
  const receivedRemoteSyncRef = useRef(false);
  const studentRestoreTimerRef = useRef<number | null>(null);

  const principal = useQuery({
    queryKey: ['me'],
    enabled,
    queryFn: () => apiRequest<UserSummary>('/auth/me'),
  });
  const currentUser = principal.data?.data;

  const classroomQuery = useQuery({
    queryKey: ['classroom', classroomId],
    enabled: active,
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
  const canBroadcast = Boolean(isTeacher || (currentUser && coEditorIds.includes(currentUser.id)));

  const isTeacherRef = useRef(isTeacher);
  const canBroadcastRef = useRef(canBroadcast);
  const currentUserRef = useRef(currentUser);
  const coEditorIdsRef = useRef(coEditorIds);
  const problemOwnerIdRef = useRef(problemOwnerId ?? '');
  const classroomOwnerIdRef = useRef(classroomOwnerId ?? '');

  useEffect(() => {
    isTeacherRef.current = isTeacher;
    canBroadcastRef.current = canBroadcast;
    currentUserRef.current = currentUser;
    coEditorIdsRef.current = coEditorIds;
    problemOwnerIdRef.current = problemOwnerId ?? '';
    classroomOwnerIdRef.current = classroomOwnerId ?? '';
    if (isTeacher && currentUser) {
      teacherIdsRef.current.add(currentUser.id);
    }
  }, [canBroadcast, classroomOwnerId, coEditorIds, currentUser, isTeacher, problemOwnerId]);

  const teacherStorageKey = classroomId && problemId ? `problem-live-yjs:${classroomId}:${problemId}` : null;

  const isAllowedSender = useCallback((senderId: string): boolean => {
    if (senderId === problemOwnerIdRef.current || senderId === classroomOwnerIdRef.current) return true;
    if (teacherIdsRef.current.has(senderId)) return true;
    return coEditorIdsRef.current.includes(senderId);
  }, []);

  // Khởi tạo Y.Doc cho bài tập hiện tại.
  useEffect(() => {
    if (!active || !problemId) {
      unbindRef.current?.();
      unbindRef.current = null;
      ydocRef.current?.destroy();
      ydocRef.current = null;
      return;
    }

    receivedRemoteSyncRef.current = false;
    const ydoc = new Y.Doc();
    const yText = ydoc.getText('code');

    ydoc.on('update', (update, origin) => {
      const currentText = yText.toString();
      setCodeText(currentText);

      if (isTeacherRef.current && teacherStorageKey && typeof window !== 'undefined') {
        window.localStorage.setItem(teacherStorageKey, uint8ToBase64(Y.encodeStateAsUpdate(ydoc)));
      } else if (!isTeacherRef.current && origin === YJS_LOCAL_ORIGIN && typeof window !== 'undefined') {
        window.localStorage.setItem(`problem-draft:${slug}`, currentText);
      }

      if (origin !== YJS_LOCAL_ORIGIN) return;
      const user = currentUserRef.current;
      if (!user || !canBroadcastRef.current) return;

      void channelRef.current?.send({
        type: 'broadcast',
        event: 'yjs-update',
        payload: { senderId: user.id, senderTabId: tabId, update: uint8ToBase64(update) },
      });
    });

    let restoredTeacherState = false;
    if (isTeacher && teacherStorageKey && typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(teacherStorageKey);
      if (saved) {
        try {
          Y.applyUpdate(ydoc, base64ToUint8(saved), 'local-restore');
          restoredTeacherState = true;
        } catch {
          restoredTeacherState = false;
        }
      }
    }

    if (!restoredTeacherState) {
      applyDeterministicSeed(ydoc, starterCode, 'seed-init');
    }

    ydocRef.current = ydoc;

    if (editorRef.current && monacoRef.current) {
      unbindRef.current?.();
      unbindRef.current = bindYTextToMonaco(ydoc, yText, editorRef.current, monacoRef.current);
    }

    return () => {
      if (studentRestoreTimerRef.current) window.clearTimeout(studentRestoreTimerRef.current);
      unbindRef.current?.();
      unbindRef.current = null;
      ydoc.destroy();
      if (ydocRef.current === ydoc) ydocRef.current = null;
    };
  }, [active, isTeacher, problemId, slug, starterCode, tabId, teacherStorageKey]);

  // Kết nối kênh Supabase Realtime Broadcast + Presence cho (classroomId, problemId).
  useEffect(() => {
    if (!active || !classroomId || !problemId || !currentUser) return;
    const supabase = getSupabaseBrowser();
    const channel = supabase.channel(`classroom-problem-live:${classroomId}:${problemId}`, {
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
        receivedRemoteSyncRef.current = true;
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
        if (!ydocRef.current || !canBroadcastRef.current) return;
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
              coEditorIds: isTeacherRef.current ? coEditorIdsRef.current : undefined,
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
          coEditorIds?: string[];
        } | undefined;
        if (!data?.update) return;
        if (data.targetTabId ? data.targetTabId !== tabId : (data.targetId && data.targetId !== currentUser.id)) return;
        if (data.senderId && !isAllowedSender(data.senderId)) return;
        if (Array.isArray(data.coEditorIds)) {
          setCoEditorIds(data.coEditorIds);
        }
        if (!ydocRef.current) return;
        receivedRemoteSyncRef.current = true;
        if (studentRestoreTimerRef.current) {
          window.clearTimeout(studentRestoreTimerRef.current);
          studentRestoreTimerRef.current = null;
        }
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
      .on('broadcast', { event: 'co-editors' }, ({ payload }: { payload?: unknown }) => {
        const data = payload as { senderId?: string; editorUserIds?: string[] } | undefined;
        if (!data?.senderId || !Array.isArray(data.editorUserIds)) return;
        if (!isAllowedSender(data.senderId)) return;
        setCoEditorIds(data.editorUserIds);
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
          canEdit: canBroadcastRef.current,
          cursor: null,
          selection: null,
        } satisfies RemotePeerPresence);

        requestSync();
        if (canBroadcastRef.current) {
          void channel.send({
            type: 'broadcast',
            event: 'yjs-peer-ready',
            payload: { senderId: currentUser.id, senderTabId: tabId },
          });
        } else {
          // Nếu giáo viên không online sau 450ms, khôi phục bài làm cá nhân đã lưu của học sinh (nếu có).
          studentRestoreTimerRef.current = window.setTimeout(() => {
            if (receivedRemoteSyncRef.current || !ydocRef.current) return;
            const savedDraft = readSavedProblemDraft(slug);
            if (savedDraft !== null && savedDraft !== ydocRef.current.getText('code').toString()) {
              replaceYText(ydocRef.current, savedDraft, 'student-restore');
            }
          }, 450);
        }
      });

    return () => {
      setConnected(false);
      channelRef.current = null;
      if (studentRestoreTimerRef.current) {
        window.clearTimeout(studentRestoreTimerRef.current);
        studentRestoreTimerRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [active, classroomId, currentUser, isAllowedSender, problemId, slug, tabId]);

  useEffect(() => {
    if (!connected || !channelRef.current || !currentUser) return;
    void channelRef.current.track({
      userId: currentUser.id,
      tabId,
      username: accountName(currentUser.email),
      color: peerColorForUser(currentUser.id),
      isTeacher,
      canEdit: canBroadcast,
      cursor: null,
      selection: null,
    } satisfies RemotePeerPresence);
  }, [canBroadcast, connected, currentUser, isTeacher, tabId]);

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
          canEdit: canBroadcastRef.current,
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

  function toggleCoEditor(studentId: string, allow: boolean) {
    if (!isTeacher || !currentUser) return;
    const nextIds = allow
      ? [...new Set([...coEditorIds, studentId])]
      : coEditorIds.filter((id) => id !== studentId);
    setCoEditorIds(nextIds);
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'co-editors',
      payload: { senderId: currentUser.id, editorUserIds: nextIds },
    });
  }

  function getCode(): string {
    return ydocRef.current?.getText('code').toString() ?? codeText;
  }

  function setCode(nextCode: string, clearStudentDraft = false) {
    if (clearStudentDraft && typeof window !== 'undefined') {
      window.localStorage.removeItem(`problem-draft:${slug}`);
    }
    if (ydocRef.current) {
      replaceYText(ydocRef.current, nextCode, YJS_LOCAL_ORIGIN);
    } else {
      setCodeText(nextCode);
    }
  }

  return {
    connected,
    isTeacher,
    canBroadcast,
    onlinePeers,
    remotePeers,
    peerCss,
    coEditorIds,
    codeText,
    getCode,
    setCode,
    toggleCoEditor,
    handleEditorMount,
  };
}
