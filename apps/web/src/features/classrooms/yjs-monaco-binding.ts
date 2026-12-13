import * as Y from 'yjs';

export const YJS_LOCAL_ORIGIN = 'monaco-local';

/** Sinh định danh riêng cho từng tab trình duyệt để đồng bộ realtime giữa nhiều cửa sổ cùng tài khoản. */
export function createLiveTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export type RemotePeerPresence = {
  userId: string;
  tabId?: string;
  username: string;
  color: string;
  isTeacher: boolean;
  canEdit: boolean;
  cursor: { lineNumber: number; column: number } | null;
  selection: {
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
  } | null;
};

type MinimalMonacoPosition = { lineNumber: number; column: number };
type MinimalMonacoRange = {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
};
type MinimalMonacoChange = {
  rangeOffset: number;
  rangeLength: number;
  text: string;
};
type MinimalMonacoModel = {
  getValue(): string;
  setValue(value: string): void;
  getPositionAt(offset: number): MinimalMonacoPosition;
  applyEdits(edits: Array<{ range: MinimalMonacoRange; text: string }>): void;
  onDidChangeContent(listener: (event: { changes: MinimalMonacoChange[] }) => void): { dispose(): void };
};
type MinimalMonacoEditor = {
  getModel(): MinimalMonacoModel | null;
  deltaDecorations(oldDecorations: string[], newDecorations: Array<Record<string, unknown>>): string[];
};
type MinimalMonacoApi = {
  Range: new (
    startLineNumber: number,
    startColumn: number,
    endLineNumber: number,
    endColumn: number,
  ) => MinimalMonacoRange;
};

/** Mã hóa Uint8Array sang Base64 để gửi qua Supabase Broadcast và lưu PostgreSQL. */
export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** Giải mã Base64 về Uint8Array cho CRDT Yjs. */
export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Khởi tạo code mẫu với clientID cố định (= 0) để các tab không bị nhân đôi code khi hợp nhất. */
export function applyDeterministicSeed(ydoc: Y.Doc, initialCode: string, origin = 'seed-init', clientId = 0): void {
  if (!initialCode) return;
  const seedDoc = new Y.Doc();
  seedDoc.clientID = clientId;
  seedDoc.getText('code').insert(0, initialCode);
  const update = Y.encodeStateAsUpdate(seedDoc);
  seedDoc.destroy();
  Y.applyUpdate(ydoc, update, origin);
}

/** Thay thế toàn bộ nội dung Y.Text trong một transaction duy nhất. */
export function replaceYText(ydoc: Y.Doc, nextCode: string, origin = YJS_LOCAL_ORIGIN): void {
  const yText = ydoc.getText('code');
  const current = yText.toString();
  if (current === nextCode) return;
  ydoc.transact(() => {
    if (current.length > 0) yText.delete(0, current.length);
    if (nextCode.length > 0) yText.insert(0, nextCode);
  }, origin);
}

/** Liên kết hai chiều giữa Y.Text (Yjs CRDT) và Monaco Editor, giữ nguyên con trỏ cục bộ. */
export function bindYTextToMonaco(
  ydoc: Y.Doc,
  yText: Y.Text,
  editor: MinimalMonacoEditor,
  monaco: MinimalMonacoApi,
): () => void {
  const model = editor.getModel();
  if (!model) return () => undefined;

  let applyingRemote = false;
  const initialText = yText.toString();
  if (model.getValue() !== initialText) {
    applyingRemote = true;
    try {
      model.setValue(initialText);
    } finally {
      applyingRemote = false;
    }
  }

  const contentSub = model.onDidChangeContent((event) => {
    if (applyingRemote) return;
    const sortedChanges = [...event.changes].sort((a, b) => b.rangeOffset - a.rangeOffset);
    ydoc.transact(() => {
      for (const change of sortedChanges) {
        if (change.rangeLength > 0) {
          yText.delete(change.rangeOffset, change.rangeLength);
        }
        if (change.text.length > 0) {
          yText.insert(change.rangeOffset, change.text);
        }
      }
    }, YJS_LOCAL_ORIGIN);
  });

  const observer = (event: Y.YTextEvent) => {
    if (event.transaction.origin === YJS_LOCAL_ORIGIN) return;
    const edits: Array<{ range: MinimalMonacoRange; text: string }> = [];
    let index = 0;
    for (const delta of event.delta) {
      if (delta.retain !== undefined) {
        index += delta.retain;
      } else if (delta.delete !== undefined) {
        const start = model.getPositionAt(index);
        const end = model.getPositionAt(index + delta.delete);
        edits.push({
          range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
          text: '',
        });
        index += delta.delete;
      } else if (typeof delta.insert === 'string') {
        const pos = model.getPositionAt(index);
        edits.push({
          range: new monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column),
          text: delta.insert,
        });
      }
    }
    if (edits.length > 0) {
      applyingRemote = true;
      try {
        model.applyEdits(edits);
      } finally {
        applyingRemote = false;
      }
    }
  };

  yText.observe(observer);
  return () => {
    contentSub.dispose();
    yText.unobserve(observer);
  };
}

const PEER_COLORS = [
  '#10b981',
  '#3b82f6',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#06b6d4',
  '#ef4444',
  '#84cc16',
];

/** Sinh màu ổn định theo userId để nhận diện con trỏ từng người trong phòng. */
export function peerColorForUser(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return PEER_COLORS[hash % PEER_COLORS.length]!;
}

/** Tạo CSS cho con trỏ & vùng chọn màu của từng người dùng đang mở phòng Live IDE. */
export function buildPeerCursorCss(peers: RemotePeerPresence[]): string {
  return peers
    .map((peer, idx) => {
      const safeColor = /^#[0-9a-fA-F]{6}$/.test(peer.color) ? peer.color : '#3b82f6';
      return `
.live-cursor-${idx} {
  border-left: 2px solid ${safeColor};
  margin-left: -1px;
}
.live-cursor-label-${idx} {
  background-color: ${safeColor};
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  padding: 0 5px;
  border-radius: 3px;
  margin-left: 2px;
}
.live-selection-${idx} {
  background-color: ${safeColor}29;
}
`;
    })
    .join('\n');
}

/** Cập nhật các decoration con trỏ và vùng bôi đen của giáo viên / học sinh khác trong Monaco. */
export function applyRemoteCursorDecorations(
  editor: MinimalMonacoEditor,
  monaco: MinimalMonacoApi,
  previousIds: string[],
  peers: RemotePeerPresence[],
): string[] {
  const decorations: Array<Record<string, unknown>> = [];
  peers.forEach((peer, idx) => {
    if (peer.selection) {
      const s = peer.selection;
      const nonEmpty =
        s.startLineNumber !== s.endLineNumber || s.startColumn !== s.endColumn;
      if (nonEmpty) {
        decorations.push({
          range: new monaco.Range(s.startLineNumber, s.startColumn, s.endLineNumber, s.endColumn),
          options: { className: `live-selection-${idx}` },
        });
      }
    }
    if (peer.cursor) {
      const c = peer.cursor;
      decorations.push({
        range: new monaco.Range(c.lineNumber, c.column, c.lineNumber, c.column),
        options: {
          className: `live-cursor-${idx}`,
          after: {
            content: `${peer.username}${peer.isTeacher ? ' (GV)' : ''}`,
            inlineClassName: `live-cursor-label-${idx}`,
          },
          stickiness: 1,
        },
      });
    }
  });
  return editor.deltaDecorations(previousIds, decorations);
}
