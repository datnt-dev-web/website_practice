import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  applyDeterministicSeed,
  base64ToUint8,
  bindYTextToMonaco,
  replaceYText,
  uint8ToBase64,
} from './yjs-monaco-binding';

describe('Yjs CRDT & Monaco binding', () => {
  it('mã hóa/giải mã Base64 và hợp nhất chỉnh sửa đồng thời không xung đột', () => {
    const teacherDoc = new Y.Doc();
    const studentDoc = new Y.Doc();
    teacherDoc.getText('code').insert(0, 'print("hello")\n');

    const initialUpdate = uint8ToBase64(Y.encodeStateAsUpdate(teacherDoc));
    Y.applyUpdate(studentDoc, base64ToUint8(initialUpdate));
    expect(studentDoc.getText('code').toString()).toBe('print("hello")\n');

    teacherDoc.getText('code').insert(0, '# GV\n');
    studentDoc.getText('code').insert(studentDoc.getText('code').length, 'print("hs")\n');

    Y.applyUpdate(studentDoc, Y.encodeStateAsUpdate(teacherDoc, Y.encodeStateVector(studentDoc)));
    Y.applyUpdate(teacherDoc, Y.encodeStateAsUpdate(studentDoc, Y.encodeStateVector(teacherDoc)));

    expect(teacherDoc.getText('code').toString()).toBe(studentDoc.getText('code').toString());
    expect(teacherDoc.getText('code').toString()).toContain('# GV');
    expect(teacherDoc.getText('code').toString()).toContain('print("hs")');
  });

  it('đồng bộ hai chiều giữa Y.Text và Monaco model giả lập', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const yTextA = docA.getText('code');
    const yTextB = docB.getText('code');

    let content = '';
    const listeners: {
      onChange?: (event: { changes: Array<{ rangeOffset: number; rangeLength: number; text: string }> }) => void;
    } = {};
    const fakeModel = {
      getValue: () => content,
      setValue: (v: string) => { content = v; },
      getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 }),
      applyEdits: (edits: Array<{ range: { startColumn: number; endColumn: number }; text: string }>) => {
        for (const e of [...edits].sort((a, b) => b.range.startColumn - a.range.startColumn)) {
          const s = e.range.startColumn - 1;
          const end = e.range.endColumn - 1;
          content = content.slice(0, s) + e.text + content.slice(end);
        }
      },
      onDidChangeContent: (
        listener: (event: { changes: Array<{ rangeOffset: number; rangeLength: number; text: string }> }) => void,
      ) => {
        listeners.onChange = listener;
        return { dispose: () => { delete listeners.onChange; } };
      },
    };
    class FakeRange {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    }

    const unbind = bindYTextToMonaco(
      docA,
      yTextA,
      { getModel: () => fakeModel, deltaDecorations: () => [] },
      { Range: FakeRange },
    );

    content = 'a = 1';
    listeners.onChange?.({ changes: [{ rangeOffset: 0, rangeLength: 0, text: 'a = 1' }] });
    expect(yTextA.toString()).toBe('a = 1');

    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    yTextB.insert(yTextB.length, '\nprint(a)');
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB, Y.encodeStateVector(docA)));

    expect(content).toBe('a = 1\nprint(a)');
    unbind();
  });

  it('applyDeterministicSeed không làm lặp code mẫu khi hai tab độc lập đồng bộ', () => {
    const teacherDoc = new Y.Doc();
    const studentDoc = new Y.Doc();
    const starter = 'import math\n\nr = float(input())\n';

    applyDeterministicSeed(teacherDoc, starter);
    applyDeterministicSeed(studentDoc, starter);

    teacherDoc.getText('code').insert(starter.length, 'hehehe');
    Y.applyUpdate(studentDoc, Y.encodeStateAsUpdate(teacherDoc, Y.encodeStateVector(studentDoc)));

    expect(studentDoc.getText('code').toString()).toBe(`${starter}hehehe`);

    replaceYText(teacherDoc, starter);
    Y.applyUpdate(studentDoc, Y.encodeStateAsUpdate(teacherDoc, Y.encodeStateVector(studentDoc)));
    expect(studentDoc.getText('code').toString()).toBe(starter);
  });
});
